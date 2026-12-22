#include "Socket.h"
#include <random>
#if ! JUCE_WINDOWS
 #include <fcntl.h>
#endif

using namespace juce;

namespace
{
    // The largest message Forma sends is a plugin's saved settings.
    constexpr uint64 longest = 48 * 1024 * 1024;

    std::array<uint8, 20> sha1 (const String& text)
    {
        MemoryBlock data (text.toRawUTF8(), text.getNumBytesAsUTF8());
        const auto bits = (uint64) data.getSize() * 8;
        const uint8 one = 0x80, zero = 0;
        data.append (&one, 1);
        while (data.getSize() % 64 != 56)
            data.append (&zero, 1);
        const auto length = ByteOrder::swapIfLittleEndian (bits);
        data.append (&length, 8);

        uint32 h[] { 0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0 };
        const auto rotate = [] (uint32 v, int by) { return (v << by) | (v >> (32 - by)); };

        for (size_t at = 0; at < data.getSize(); at += 64)
        {
            uint32 w[80];
            for (size_t i = 0; i < 16; ++i)
                w[i] = ByteOrder::bigEndianInt (addBytesToPointer (data.getData(), at + i * 4));
            for (size_t i = 16; i < 80; ++i)
                w[i] = rotate (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);

            auto a = h[0], b = h[1], c = h[2], d = h[3], e = h[4];
            for (size_t i = 0; i < 80; ++i)
            {
                const auto f = i < 20 ? ((b & c) | (~b & d)) + 0x5a827999
                             : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1
                             : i < 60 ? ((b & c) | (b & d) | (c & d)) + 0x8f1bbcdc
                                      : (b ^ c ^ d) + 0xca62c1d6;
                const auto next = rotate (a, 5) + f + e + w[i];
                e = d; d = c; c = rotate (b, 30); b = a; a = next;
            }
            h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e;
        }

        std::array<uint8, 20> digest;
        for (size_t i = 0; i < 20; ++i)
            digest[i] = (uint8) (h[i / 4] >> (24 - 8 * (i % 4)));
        return digest;
    }

    void refuse (StreamingSocket& socket, const char* status)
    {
        const auto reply = "HTTP/1.1 " + String (status) + "\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
        socket.write (reply.toRawUTF8(), (int) reply.getNumBytesAsUTF8());
    }
}

bool Socket::readRequest (StreamingSocket& socket, int port, Request& request, String& key)
{
    std::string text;
    const auto deadline = Time::getMillisecondCounter() + 5000;
    while (text.find ("\r\n\r\n") == std::string::npos)
    {
        const auto left = (int) (deadline - Time::getMillisecondCounter());
        char c = 0;
        if (left <= 0 || text.size() > 16384 || socket.waitUntilReady (true, left) != 1 || socket.read (&c, 1, false) != 1)
            return false;
        text += c;
    }

    const auto lines = StringArray::fromLines (String::fromUTF8 (text.data(), (int) text.size()));
    const auto first = StringArray::fromTokens (lines[0], " ", {});
    StringPairArray headers;
    for (int i = 1; i < lines.size(); ++i)
        if (lines[i].containsChar (':'))
            headers.set (lines[i].upToFirstOccurrenceOf (":", false, false).trim(),
                         lines[i].fromFirstOccurrenceOf (":", false, false).trim());

    request.path = first[1];
    request.origin = headers["Origin"];
    key = headers["Sec-WebSocket-Key"];

    // A page can point its own domain name at this computer. Its Host gives that away.
    const auto host = headers["Host"];
    const auto suffix = ":" + String (port);
    const auto here = host == "127.0.0.1" + suffix || host.equalsIgnoreCase ("localhost" + suffix);
    // Browsers always say which site is asking, and pages can't change it.
    const auto site = request.origin.startsWith ("https://") || request.origin.startsWith ("http://");

    if (first[0] != "GET" || ! headers["Upgrade"].equalsIgnoreCase ("websocket") || key.length() != 24)
    {
        refuse (socket, "426 Upgrade Required");
        return false;
    }
    if (! here || ! site || request.origin.length() > 260)
    {
        refuse (socket, "403 Forbidden");
        return false;
    }
    return true;
}

Socket::Socket (std::unique_ptr<StreamingSocket> s, const String& key) : socket (std::move (s))
{
    const auto digest = sha1 (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11");
    const auto reply = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "
                       + Base64::toBase64 (digest.data(), digest.size()) + "\r\n\r\n";
    const auto size = (int) reply.getNumBytesAsUTF8();
    if (socket->write (reply.toRawUTF8(), size) != size)
        open = false;
}

Socket::~Socket() { close(); }

void Socket::close()
{
    if (open.exchange (false))
        socket->close();
}

bool Socket::take (void* into, int size)
{
    return size == 0 || (open && socket->read (into, size, true) == size);
}

Socket::Kind Socket::read (MemoryBlock& message)
{
    message.reset();
    auto kind = Kind::closed;

    while (open)
    {
        uint8 head[2];
        if (! take (head, 2))
            break;
        const auto opcode = head[0] & 15;
        const auto last = (head[0] & 128) != 0;
        uint64 size = head[1] & 127;
        // Browsers always mask what they send.
        if ((head[1] & 128) == 0 || (head[0] & 0x70) != 0)
            break;

        if (size == 126)
        {
            uint8 wide[2];
            if (! take (wide, 2)) break;
            size = ByteOrder::bigEndianShort (wide);
        }
        else if (size == 127)
        {
            uint8 wide[8];
            if (! take (wide, 8)) break;
            size = (uint64) ByteOrder::bigEndianInt64 (wide);
        }
        const auto control = opcode >= 8;
        if (size + message.getSize() > longest || (control && size > 125))
            break;

        uint8 mask[4];
        if (! take (mask, 4))
            break;
        MemoryBlock part ((size_t) size);
        if (! take (part.getData(), (int) size))
            break;
        auto* bytes = static_cast<uint8*> (part.getData());
        for (size_t i = 0; i < part.getSize(); ++i)
            bytes[i] ^= mask[i & 3];

        if (opcode == 8)
        {
            frame (8, part.getData(), part.getSize());
            break;
        }
        if (opcode == 9)
        {
            frame (10, part.getData(), part.getSize());
            continue;
        }
        if (control)
            continue;
        if (opcode != 0)
            kind = opcode == 1 ? Kind::text : Kind::binary;
        message.append (part.getData(), part.getSize());
        if (last)
            return kind;
    }
    close();
    return Kind::closed;
}

bool Socket::frame (int opcode, const void* data, size_t size)
{
    uint8 head[10] { (uint8) (128 | opcode) };
    size_t length = 2;
    if (size < 126)
        head[1] = (uint8) size;
    else if (size < 65536)
    {
        head[1] = 126;
        head[2] = (uint8) (size >> 8);
        head[3] = (uint8) size;
        length = 4;
    }
    else
    {
        head[1] = 127;
        for (size_t i = 0; i < 8; ++i)
            head[2 + i] = (uint8) ((uint64) size >> (56 - 8 * i));
        length = 10;
    }

    // One write per message, so small blocks of sound leave straight away.
    MemoryBlock packet (length + size);
    packet.copyFrom (head, 0, length);
    if (size > 0)
        packet.copyFrom (data, (int) length, size);

    const ScopedLock lock (writing);
    for (size_t sent = 0; sent < packet.getSize();)
    {
        const auto n = open ? socket->write (addBytesToPointer (packet.getData(), sent), (int) (packet.getSize() - sent)) : -1;
        if (n <= 0)
            return false;
        sent += (size_t) n;
    }
    return true;
}

bool Socket::send (const var& message)
{
    const auto text = JSON::toString (message, true);
    return frame (1, text.toRawUTF8(), text.getNumBytesAsUTF8());
}

bool Socket::send (const void* data, size_t size) { return frame (2, data, size); }

void keepFromChildren (const StreamingSocket& s)
{
   #if ! JUCE_WINDOWS
    fcntl (s.getRawSocketHandle(), F_SETFD, FD_CLOEXEC);
   #else
    ignoreUnused (s);
   #endif
}

String makeToken()
{
    // The operating system's secure source. JUCE's own random numbers can be predicted.
    std::random_device source;
    uint32 words[8];
    for (auto& word : words)
        word = (uint32) source();
    return String::toHexString (words, sizeof (words), 0);
}

bool sameToken (const String& a, const String& b)
{
    if (a.length() != b.length())
        return false;
    int difference = 0;
    for (int i = 0; i < a.length(); ++i)
        difference |= (int) (a[i] ^ b[i]);
    return difference == 0;
}

#pragma once
#include <JuceHeader.h>

/** The server's end of one browser WebSocket connection. */
class Socket
{
public:
    enum class Kind { closed, text, binary };

    struct Request
    {
        juce::String path, origin;
    };

    /** Reads the browser's request without answering it. Returns false for anything
        that isn't a WebSocket request from a web page to this computer. */
    static bool readRequest (juce::StreamingSocket&, int port, Request&, juce::String& key);

    /** Takes over the connection and accepts it. */
    Socket (std::unique_ptr<juce::StreamingSocket>, const juce::String& key);
    ~Socket();

    /** Waits for the next whole message. */
    Kind read (juce::MemoryBlock&);
    bool send (const juce::var&);
    bool send (const void* data, size_t size);
    void close();

private:
    bool take (void*, int);
    bool frame (int opcode, const void*, size_t);

    std::unique_ptr<juce::StreamingSocket> socket;
    juce::CriticalSection writing;
    std::atomic<bool> open { true };
};

/** Stops plugin processes inheriting a connection. One that outlives a crash of the
    app would otherwise keep the port, and the app couldn't start again. */
void keepFromChildren (const juce::StreamingSocket&);

/** A random value no web page can guess. */
juce::String makeToken();
/** Compares without revealing where two tokens first differ. */
bool sameToken (const juce::String&, const juce::String&);

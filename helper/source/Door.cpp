#include "Door.h"

using namespace juce;

namespace
{
    var note (const String& type, std::initializer_list<std::pair<const char*, var>> values = {})
    {
        auto* message = new DynamicObject();
        message->setProperty ("type", type);
        for (const auto& [name, value] : values)
            message->setProperty (name, value);
        return message;
    }
}

/** One browser tab. Until its site is allowed it learns nothing but "asking". */
class Door::Visitor : public Thread
{
public:
    Visitor (Door& d, std::unique_ptr<StreamingSocket> s) : Thread ("Visitor"), door (d), incoming (std::move (s)) {}

    ~Visitor() override
    {
        leave();
        stopThread (3000);
    }

    void leave()
    {
        signalThreadShouldExit();
        const ScopedLock sl (door.lock);
        if (socket != nullptr)
            socket->close();
        else if (incoming != nullptr)
            incoming->close();
    }

    void admit()
    {
        if (! inside.exchange (true))
        {
            socket->send (note ("hello", { { "version", FORMA_VERSION } }));
            socket->send (door.library.list());
        }
    }

    void turnAway (const String& reason)
    {
        socket->send (note ("refused", { { "reason", reason } }));
        socket->close();
    }

    void run() override
    {
        Socket::Request request;
        String key;
        if (! Socket::readRequest (*incoming, Door::port, request, key))
            return;
        {
            auto ready = std::make_unique<Socket> (std::move (incoming), key);
            const ScopedLock sl (door.lock);
            origin = request.origin;
            socket = std::move (ready);
        }
        if (threadShouldExit())
            return;

        if (door.mayEnter (origin))
            admit();
        else
            door.ask (*this);

        MemoryBlock data;
        for (;;)
        {
            const auto kind = socket->read (data);
            if (kind == Socket::Kind::closed || threadShouldExit())
                return;
            if (! inside || kind != Socket::Kind::text)
                continue;
            const auto message = JSON::parse (data.toString());
            const auto type = message["type"].toString();
            if (type == "list")
                socket->send (door.library.list());
            else if (type == "rescan")
                door.library.refresh (true);
            else if (type == "open")
            {
                auto reply = door.open (message["id"].toString(), origin);
                reply.getDynamicObject()->setProperty ("ticket", message["ticket"]);
                socket->send (reply);
            }
        }
    }

    Door& door;
    std::unique_ptr<StreamingSocket> incoming;
    std::unique_ptr<Socket> socket;
    String origin;
    std::atomic<bool> inside { false };
};

Door::Door (PropertiesFile& s, Library& l, const StringArray& allowed) : Thread ("Door"), settings (s), library (l)
{
    sites = StringArray::fromLines (settings.getValue ("sites"));
    sites.addArray (allowed);
    sites.removeEmptyStrings();
    library.onChange = [this] { announce(); };
    listening = listener.createListener (port, "127.0.0.1");
    if (listening)
    {
        keepFromChildren (listener);
        startThread();
    }
}

Door::~Door()
{
    library.onChange = nullptr;
    signalThreadShouldExit();
    listener.close();
    stopThread (3000);
    visitors.clear();
    for (auto& player : players)
        player->kill();
}

StringArray Door::allowedSites() const
{
    const ScopedLock sl (lock);
    return sites;
}

void Door::forgetSites()
{
    const ScopedLock sl (lock);
    sites.clear();
    refused.clear();
    settings.setValue ("sites", "");
    settings.saveIfNeeded();
    for (auto& visitor : visitors)
        if (visitor->socket != nullptr)
            visitor->socket->close();
}

bool Door::mayEnter (const String& origin) const
{
    const ScopedLock sl (lock);
    return sites.contains (origin);
}

void Door::run()
{
    while (! threadShouldExit())
    {
        std::unique_ptr<StreamingSocket> next (listener.waitForNextConnection());
        if (next == nullptr)
        {
            wait (50);
            continue;
        }
        keepFromChildren (*next);
        std::vector<std::unique_ptr<Visitor>> gone;
        {
            const ScopedLock sl (lock);
            for (auto it = visitors.begin(); it != visitors.end();)
            {
                if ((*it)->isThreadRunning())
                    ++it;
                else
                {
                    gone.push_back (std::move (*it));
                    it = visitors.erase (it);
                }
            }
            if (visitors.size() >= 32)
                continue;
            visitors.push_back (std::make_unique<Visitor> (*this, std::move (next)));
            visitors.back()->startThread();
        }
    }
}

void Door::announce()
{
    const auto message = library.list();
    const ScopedLock sl (lock);
    for (auto& visitor : visitors)
        if (visitor->inside)
            visitor->socket->send (message);
}

void Door::ask (Visitor& visitor)
{
    const auto origin = visitor.origin;
    {
        const ScopedLock sl (lock);
        // A site gets one answer until this app is restarted, and only one
        // question is on screen at a time, so a page can't nag.
        if (refused.contains (origin) || (asking.isNotEmpty() && asking != origin))
        {
            visitor.turnAway (refused.contains (origin) ? "refused" : "busy");
            return;
        }
        visitor.socket->send (note ("asking"));
        if (asking == origin)
            return;
        asking = origin;
    }

    MessageManager::callAsync ([weak = WeakReference<Door> (this), origin]
    {
        if (weak == nullptr)
            return;
        Process::makeForegroundProcess();
        const auto options = MessageBoxOptions()
                                 .withIconType (MessageBoxIconType::NoIcon)
                                 .withTitle ("Forma Plugins: let this website play your plugins?")
                                 .withMessage (origin + "\n\nOnly allow this if it is the address you use for Forma. "
                                               "It will be able to open the instrument plugins on this computer.")
                                 .withButton (MessageBoxButtonOptions ("Don't Allow", 0)
                                                  .withRole (MessageBoxButtonRole::cancel)
                                                  .withPreferredAction())
                                 .withButton (MessageBoxButtonOptions ("Allow", 1));
        AlertWindow::showAsync (options, [weak, origin] (int button)
        {
            if (weak != nullptr)
                weak->answer (origin, button == 1);
        });
    });
}

void Door::answer (const String& origin, bool yes)
{
    const ScopedLock sl (lock);
    asking.clear();
    if (yes)
    {
        sites.addIfNotAlreadyThere (origin);
        settings.setValue ("sites", sites.joinIntoString ("\n"));
        settings.saveIfNeeded();
    }
    else
        refused.addIfNotAlreadyThere (origin);

    for (auto& visitor : visitors)
        if (visitor->socket != nullptr && visitor->origin == origin && ! visitor->inside)
        {
            if (yes)
                visitor->admit();
            else
                visitor->turnAway ("refused");
        }
}

var Door::open (const String& id, const String& origin)
{
    PluginDescription description;
    if (! library.find (id, description))
        return note ("failed", { { "reason", "missing" } });

    {
        const ScopedLock sl (lock);
        std::erase_if (players, [] (const auto& p) { return ! p->isRunning(); });
        if (players.size() >= 64)
            return note ("failed", { { "reason", "full" } });
    }

    const auto xml = description.createXml()->toString (XmlElement::TextFormat().singleLine().withoutHeader());
    auto player = std::make_unique<ChildProcess>();
    if (player->start ({ File::getSpecialLocation (File::currentExecutableFile).getFullPathName(),
                         "--play", Base64::toBase64 (xml), origin },
                       ChildProcess::wantStdOut))
    {
        // It picks its own port and token, and says them once on its output.
        // Command lines are visible to other people on this computer, output isn't.
        String line;
        char c;
        while (line.length() < 4096 && player->readProcessOutput (&c, 1) == 1)
        {
            if (c != '\n')
            {
                line << String::charToString ((juce_wchar) (uint8) c);
                continue;
            }
            const auto words = StringArray::fromTokens (line, " ", {});
            if (words[0] == "forma-player" && words.size() == 3)
            {
                const ScopedLock sl (lock);
                players.push_back (std::move (player));
                return note ("opened", { { "port", words[1].getIntValue() }, { "token", words[2] } });
            }
            line.clear();
        }
        player->kill();
    }
    return note ("failed", { { "reason", "start" } });
}

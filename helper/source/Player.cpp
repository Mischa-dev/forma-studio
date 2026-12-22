#include "Player.h"
#include <iostream>
#include <thread>

using namespace juce;

namespace
{
    constexpr int block = 512, mostFrames = 8192, mostEvents = 4096;

    // The layout of a request for sound. See src/plugins/wire.ts.
    struct Request
    {
        uint32 type, serial, frames, flags;
        double bpm, beat;
        uint32 beats, unit, events, spare;
    };
    struct Event
    {
        uint32 at;
        uint8 bytes[4];
    };
    struct Reply
    {
        uint32 type, serial, frames, flags;
    };
    static_assert (sizeof (Request) == 48 && sizeof (Event) == 8 && sizeof (Reply) == 16);
    enum { playing = 1, restart = 2 };

    template <typename Fn>
    void onMessageThread (Fn&& fn)
    {
        MessageManager::callSync ([&] { fn(); return true; });
    }

    void leave()
    {
        // A plugin that hangs while closing must not leave its process behind.
        std::thread ([] { Thread::sleep (4000); std::_Exit (0); }).detach();
        MessageManager::callAsync ([] { JUCEApplicationBase::quit(); });
    }
}

class Player::Window : public DocumentWindow
{
public:
    Window (Player& p, AudioProcessorEditor* editor)
        : DocumentWindow (p.plugin->getName(), Colours::black, DocumentWindow::closeButton), player (p)
    {
        setUsingNativeTitleBar (true);
        setContentOwned (editor, true);
        setResizable (editor->isResizable(), false);
        centreWithSize (getWidth(), getHeight());
        // Stay above the browser, as plugin windows do in other music apps.
        setAlwaysOnTop (true);
        setVisible (true);
        toFront (true);
    }
    ~Window() override { clearContentComponent(); }
    void activeWindowStatusChanged() override
    {
        // Some plugins never say when a setting changed. Look when someone goes back to Forma.
        DocumentWindow::activeWindowStatusChanged();
        if (! isActiveWindow())
            MessageManager::callAsync ([safe = SafePointer<Window> (this)]
            {
                if (safe != nullptr)
                    safe->player.reportSettings (false);
            });
    }
    void closeButtonPressed() override
    {
        MessageManager::callAsync ([&p = player] { p.showWindow (false); });
    }

private:
    Player& player;
};

Player::Player (const PluginDescription& d, const String& o)
    : Thread ("Player"), description (d), origin (o), token (makeToken())
{
    addDefaultFormatsToManager (formats);
    startThread (Priority::highest);
    startTimer (250);
}

Player::~Player()
{
    stopTimer();
    listener.close();
    if (socket != nullptr)
        socket->close();
    stopThread (2000);
    window.reset();
    if (plugin != nullptr)
    {
        plugin->removeListener (this);
        plugin->setPlayHead (nullptr);
        plugin->releaseResources();
    }
}

std::unique_ptr<Socket> Player::welcome()
{
    if (! listener.createListener (0, "127.0.0.1"))
        return {};
    std::cout << "forma-player " << listener.getBoundPort() << " " << token << std::endl;
    // Plugins like to print. Nobody is listening from here on.
    const auto* nowhere =
       #if JUCE_WINDOWS
        "NUL";
       #else
        "/dev/null";
       #endif
    ignoreUnused (std::freopen (nowhere, "w", stdout));

    const auto deadline = Time::getMillisecondCounter() + 20000;
    while (! threadShouldExit() && Time::getMillisecondCounter() < deadline)
    {
        if (listener.waitUntilReady (true, 200) != 1)
            continue;
        std::unique_ptr<StreamingSocket> next (listener.waitForNextConnection());
        Socket::Request request;
        String key;
        if (next != nullptr && Socket::readRequest (*next, listener.getBoundPort(), request, key)
            && request.origin == origin && sameToken (request.path, "/" + token))
        {
            listener.close();
            return std::make_unique<Socket> (std::move (next), key);
        }
    }
    return {};
}

void Player::run()
{
    socket = welcome();
    MemoryBlock message;
    while (socket != nullptr && ! threadShouldExit())
    {
        const auto kind = socket->read (message);
        if (kind == Socket::Kind::closed)
            break;
        if (kind == Socket::Kind::binary)
            render (message);
        else
            handle (JSON::parse (message.toString()));
    }
    if (! threadShouldExit())
        leave();
}

void Player::handle (const var& message)
{
    const auto type = message["type"].toString();
    if (type == "start" && plugin == nullptr)
        start (message);
    else if (plugin == nullptr)
        return;
    else if (type == "window")
        onMessageThread ([&] { showWindow ((bool) message["open"]); });
    else if (type == "settings")
        onMessageThread ([&] { applySettings (message["settings"].toString()); });
    else if (type == "report")
        onMessageThread ([&] { reportSettings (true); });
}

void Player::start (const var& message)
{
    rate = jlimit (8000.0, 192000.0, (double) message["rate"]);
    String error;
    auto next = formats.createPluginInstance (description, rate, block, error);

    auto* answer = new DynamicObject();
    const var held (answer);
    if (next == nullptr)
    {
        answer->setProperty ("type", "failed");
        answer->setProperty ("reason", error);
        socket->send (held);
        return;
    }

    onMessageThread ([&]
    {
        next->disableNonMainBuses();
        auto layout = next->getBusesLayout();
        if (! layout.outputBuses.isEmpty() && layout.getMainOutputChannelSet() != AudioChannelSet::stereo())
        {
            layout.outputBuses.getReference (0) = AudioChannelSet::stereo();
            next->setBusesLayout (layout);
        }
        next->setNonRealtime ((bool) message["offline"]);
        next->setPlayHead (this);
        next->setRateAndBufferSizeDetails (rate, block);
        next->prepareToPlay (rate, block);
        buffer.setSize (jmax (2, next->getTotalNumInputChannels(), next->getTotalNumOutputChannels()), block);
        plugin = std::move (next);
        applySettings (message["settings"].toString());
        if (known.isEmpty())
            known = settingsText();
        plugin->addListener (this);
        lastTouch = 0;
    });

    answer->setProperty ("type", "ready");
    answer->setProperty ("name", plugin->getName());
    answer->setProperty ("latency", plugin->getLatencySamples());
    socket->send (held);
}

Optional<AudioPlayHead::PositionInfo> Player::getPosition() const { return position; }

void Player::render (const MemoryBlock& message)
{
    Request request;
    if (plugin == nullptr || message.getSize() < sizeof (request))
        return;
    memcpy (&request, message.getData(), sizeof (request));
    if (request.type != 1 || request.frames > mostFrames || request.events > mostEvents
        || message.getSize() != sizeof (request) + request.events * sizeof (Event))
        return;
    const auto* events = static_cast<const char*> (message.getData()) + sizeof (request);

    const ScopedNoDenormals fast;
    const auto frames = (int) request.frames;
    reply.setSize (sizeof (Reply) + (size_t) frames * 2 * sizeof (float));
    auto* left = reinterpret_cast<float*> (static_cast<char*> (reply.getData()) + sizeof (Reply));
    auto* right = left + frames;

    if ((request.flags & restart) != 0)
        plugin->reset();

    float peak = 0;
    uint32 used = 0;
    MidiBuffer midi;
    for (int from = 0; from < frames; from += block)
    {
        const auto size = jmin (block, frames - from);
        midi.clear();
        if (from == 0 && (request.flags & restart) != 0)
            for (int channel = 1; channel <= 16; ++channel)
                midi.addEvent (MidiMessage::allNotesOff (channel), 0);
        for (; used < request.events; ++used)
        {
            Event event;
            memcpy (&event, events + used * sizeof (Event), sizeof (Event));
            if (event.at >= (uint32) (from + size) && from + size < frames)
                break;
            const auto length = MidiMessage::getMessageLengthFromFirstByte (event.bytes[0]);
            if (event.bytes[0] >= 0x80 && event.bytes[0] < 0xf0)
                midi.addEvent (event.bytes, length, jlimit (0, size - 1, (int) event.at - from));
        }

        const auto beat = request.beat + from / rate * request.bpm / 60;
        const auto bar = 4.0 * jmax (1u, request.beats) / jmax (1u, request.unit);
        position = {};
        position.setBpm (request.bpm);
        position.setTimeSignature (TimeSignature { (int) request.beats, (int) request.unit });
        position.setPpqPosition (beat);
        position.setPpqPositionOfLastBarStart (std::floor (beat / bar) * bar);
        position.setTimeInSeconds (beat * 60 / request.bpm);
        position.setTimeInSamples ((int64) (beat * 60 / request.bpm * rate));
        position.setIsPlaying ((request.flags & playing) != 0);

        AudioBuffer<float> part (buffer.getArrayOfWritePointers(), buffer.getNumChannels(), size);
        part.clear();
        {
            const ScopedLock sl (plugin->getCallbackLock());
            plugin->processBlock (part, midi);
        }

        const auto channels = plugin->getMainBusNumOutputChannels();
        const float* sources[] { part.getReadPointer (0), part.getReadPointer (channels > 1 ? 1 : 0) };
        for (int side = 0; side < 2; ++side)
        {
            auto* out = (side == 0 ? left : right) + from;
            for (int i = 0; i < size; ++i)
            {
                // One bad number would silence the whole mix in a browser.
                const auto v = sources[side][i];
                out[i] = channels > 0 && std::isfinite (v) ? jlimit (-16.0f, 16.0f, v) : 0.0f;
                peak = jmax (peak, std::abs (out[i]));
            }
        }
    }

    const Reply head { 1, request.serial, request.frames, peak > 1.0e-5f ? 1u : 0u };
    memcpy (reply.getData(), &head, sizeof (head));
    socket->send (reply.getData(), reply.getSize());
}

void Player::showWindow (bool open)
{
    if (open && window != nullptr)
        window->toFront (true);
    else if (open)
    {
        auto* editor = plugin->createEditorAndMakeActive();
        if (editor == nullptr)
            editor = new GenericAudioProcessorEditor (*plugin);
        Process::makeForegroundProcess();
        window = std::make_unique<Window> (*this, editor);
    }
    else if (window != nullptr)
    {
        window.reset();
        reportSettings (false);
    }

    auto* message = new DynamicObject();
    message->setProperty ("type", "window");
    message->setProperty ("open", window != nullptr);
    socket->send (var (message));
}

String Player::settingsText()
{
    MemoryBlock data;
    plugin->getStateInformation (data);
    return Base64::toBase64 (data.getData(), data.getSize());
}

void Player::applySettings (const String& text)
{
    if (text.isEmpty())
        return;
    MemoryOutputStream data;
    if (! Base64::convertFromBase64 (data, text))
        return;
    plugin->setStateInformation (data.getData(), (int) data.getDataSize());
    known = text;
    lastTouch = 0;
}

void Player::reportSettings (bool always)
{
    lastTouch = 0;
    const auto text = settingsText();
    if (text == known && ! always)
        return;
    known = text;
    auto* message = new DynamicObject();
    message->setProperty ("type", "settings");
    message->setProperty ("settings", text);
    socket->send (var (message));
}

void Player::timerCallback()
{
    // Wait for a knob to come to rest. Changes only count while the window is
    // open, because many plugins move their own controls as they play.
    const auto touch = lastTouch.load();
    if (plugin != nullptr && window != nullptr && touch != 0 && Time::getMillisecondCounter() - touch > 400)
        reportSettings (false);
}

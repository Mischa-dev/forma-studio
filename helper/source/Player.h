#pragma once
#include "Socket.h"

/** One plugin in a process of its own. If the plugin crashes, only its track goes
    quiet. Forma decides when sound is made: it sends notes and asks for the next
    stretch of sound, so nothing here keeps time or talks to the speakers. */
class Player : private juce::Thread,
               private juce::Timer,
               private juce::AudioPlayHead,
               private juce::AudioProcessorListener
{
public:
    Player (const juce::PluginDescription&, const juce::String& origin);
    ~Player() override;

private:
    class Window;

    void run() override;
    void timerCallback() override;
    juce::Optional<PositionInfo> getPosition() const override;
    void audioProcessorParameterChanged (juce::AudioProcessor*, int, float) override { touched(); }
    void audioProcessorChanged (juce::AudioProcessor*, const ChangeDetails&) override { touched(); }

    std::unique_ptr<Socket> welcome();
    void handle (const juce::var&);
    void start (const juce::var&);
    void render (const juce::MemoryBlock&);
    void showWindow (bool);
    void touched() { lastTouch = juce::jmax (1u, juce::Time::getMillisecondCounter()); }
    juce::String settingsText();
    void applySettings (const juce::String&);
    void reportSettings (bool always);

    const juce::PluginDescription description;
    const juce::String origin, token;
    juce::StreamingSocket listener;
    std::unique_ptr<Socket> socket;
    juce::AudioPluginFormatManager formats;
    std::unique_ptr<juce::AudioPluginInstance> plugin;
    std::unique_ptr<Window> window;

    juce::AudioBuffer<float> buffer;
    juce::MemoryBlock reply;
    double rate = 48000;
    PositionInfo position;
    std::atomic<juce::uint32> lastTouch { 0 };
    juce::String known;
};

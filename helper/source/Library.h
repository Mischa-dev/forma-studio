#pragma once
#include <JuceHeader.h>

/** The instruments installed on this computer. */
class Library : private juce::Thread
{
public:
    struct Item
    {
        // Stays the same on another computer with the same plugin, so songs can travel.
        juce::String id, name, maker, format;
        juce::PluginDescription description;
    };

    explicit Library (juce::PropertiesFile&);
    ~Library() override;

    /** Looks for new plugins in the background. */
    void refresh (bool everything);
    juce::var list() const;
    bool find (const juce::String& id, juce::PluginDescription&) const;
    /** Called on any thread when the list has grown or the search has finished. */
    std::function<void()> onChange;

    /** Runs in a separate process, because some plugins crash when they are opened. */
    static void examine (const juce::File& plugin, const juce::File& result);

private:
    void run() override;
    void add (const juce::Array<Item>&);

    juce::PropertiesFile& settings;
    juce::CriticalSection lock;
    juce::Array<Item> items;
    std::atomic<bool> searching { false }, again { false };
};

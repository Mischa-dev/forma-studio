#pragma once
#include "Library.h"
#include "Socket.h"

/** Listens on this computer only. Lets approved copies of Forma see the plugin
    list and start plugins, each in a process of its own. */
class Door : private juce::Thread
{
public:
    static constexpr int port = 47810;

    Door (juce::PropertiesFile&, Library&, const juce::StringArray& allowed);
    ~Door() override;

    bool isListening() const { return listening; }
    juce::StringArray allowedSites() const;
    void forgetSites();

private:
    class Visitor;

    void run() override;
    bool mayEnter (const juce::String& origin) const;
    void ask (Visitor&);
    void answer (const juce::String& origin, bool yes);
    void announce();
    juce::var open (const juce::String& id, const juce::String& origin);

    juce::PropertiesFile& settings;
    Library& library;
    juce::StreamingSocket listener;
    bool listening = false;
    mutable juce::CriticalSection lock;
    juce::StringArray sites, refused;
    juce::String asking;
    std::vector<std::unique_ptr<Visitor>> visitors;
    std::vector<std::unique_ptr<juce::ChildProcess>> players;

    JUCE_DECLARE_WEAK_REFERENCEABLE (Door)
};

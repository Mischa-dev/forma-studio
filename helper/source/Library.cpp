#include "Library.h"

using namespace juce;

namespace
{
    Library::Item describe (const PluginDescription& d)
    {
        return { "vst3:" + String::toHexString (d.uniqueId) + ":" + d.name.substring (0, 80),
                 d.name, d.manufacturerName, "VST3", d };
    }

   #if JUCE_MAC
    // The system already knows every Audio Unit's name, so none has to be opened.
    Array<Library::Item> audioUnits()
    {
        Array<Library::Item> found;
        AudioUnitPluginFormat format;
        for (const auto& id : format.searchPathsForPlugins ({}, true, true))
        {
            if (! id.contains (":Synths/"))
                continue;
            const auto full = format.getNameOfPluginFromIdentifier (id);
            PluginDescription d;
            d.pluginFormatName = format.getName();
            d.fileOrIdentifier = id;
            d.isInstrument = true;
            d.name = full.fromFirstOccurrenceOf (":", false, false).trim();
            d.manufacturerName = full.upToFirstOccurrenceOf (":", false, false).trim();
            if (d.name.isEmpty())
                std::swap (d.name, d.manufacturerName);
            found.add ({ "au:" + id.fromLastOccurrenceOf ("/", false, false), d.name, d.manufacturerName, "Audio Unit", d });
        }
        return found;
    }
   #endif
}

Library::Library (PropertiesFile& s) : Thread ("Library"), settings (s) { refresh (false); }
Library::~Library() { stopThread (4000); }

void Library::refresh (bool everything)
{
    if (everything)
    {
        settings.removeValue ("plugins");
        const ScopedLock sl (lock);
        items.clear();
    }
    again = true;
    searching = true;
    startThread (Priority::low);
}

void Library::add (const Array<Item>& more)
{
    if (more.isEmpty())
        return;
    {
        const ScopedLock sl (lock);
        for (const auto& item : more)
        {
            const auto same = [&] (const Item& i) { return i.id == item.id; };
            if (std::none_of (items.begin(), items.end(), same))
                items.add (item);
        }
    }
    if (onChange)
        onChange();
}

void Library::run()
{
    while (again.exchange (false) && ! threadShouldExit())
    {
       #if JUCE_MAC
        add (audioUnits());
       #endif

        VST3PluginFormat format;
        const auto known = parseXML (settings.getValue ("plugins"));
        XmlElement next ("PLUGINS");
        for (const auto& path : format.searchPathsForPlugins (format.getDefaultLocationsToSearch(), true, true))
        {
            if (threadShouldExit())
                return;
            const File file (path);
            const auto modified = String (file.getLastModificationTime().toMilliseconds());
            std::unique_ptr<XmlElement> entry;
            if (known != nullptr)
                for (auto* e : known->getChildIterator())
                    if (e->getStringAttribute ("path") == path && e->getStringAttribute ("modified") == modified)
                        entry = std::make_unique<XmlElement> (*e);

            if (entry == nullptr)
            {
                entry = std::make_unique<XmlElement> ("FILE");
                entry->setAttribute ("path", path);
                entry->setAttribute ("modified", modified);

                const TemporaryFile result (".xml");
                ChildProcess child;
                if (child.start ({ File::getSpecialLocation (File::currentExecutableFile).getFullPathName(),
                                   "--examine", path, result.getFile().getFullPathName() }, 0))
                {
                    for (int i = 0; i < 600 && child.isRunning() && ! threadShouldExit(); ++i)
                        wait (100);
                    if (child.isRunning())
                        child.kill();
                }
                // Nothing here means it crashed, hung or couldn't be opened. It
                // is remembered as empty until the file changes.
                if (const auto found = parseXML (result.getFile()))
                    for (auto* e : found->getChildIterator())
                        entry->addChildElement (new XmlElement (*e));
            }

            Array<Item> instruments;
            for (auto* e : entry->getChildIterator())
            {
                PluginDescription d;
                if (d.loadFromXml (*e) && d.isInstrument)
                    instruments.add (describe (d));
            }
            add (instruments);
            next.addChildElement (entry.release());
        }
        if (! again)
        {
            settings.setValue ("plugins", next.toString());
            settings.saveIfNeeded();
        }
    }
    searching = false;
    if (onChange)
        onChange();
}

void Library::examine (const File& plugin, const File& result)
{
    VST3PluginFormat format;
    OwnedArray<PluginDescription> found;
    format.findAllTypesForFile (found, plugin.getFullPathName());
    XmlElement list ("FOUND");
    for (const auto* d : found)
        list.addChildElement (d->createXml().release());
    list.writeTo (result);
}

var Library::list() const
{
    Array<var> rows;
    {
        const ScopedLock sl (lock);
        for (const auto& item : items)
        {
            auto* row = new DynamicObject();
            row->setProperty ("id", item.id);
            row->setProperty ("name", item.name);
            row->setProperty ("maker", item.maker);
            row->setProperty ("format", item.format);
            rows.add (row);
        }
    }
    auto* message = new DynamicObject();
    message->setProperty ("type", "list");
    message->setProperty ("searching", searching.load());
    message->setProperty ("plugins", rows);
    return message;
}

bool Library::find (const String& id, PluginDescription& description) const
{
    const ScopedLock sl (lock);
    for (const auto& item : items)
        if (item.id == id)
        {
            description = item.description;
            return true;
        }
    return false;
}

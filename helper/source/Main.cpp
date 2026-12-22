#include "Door.h"
#include "Player.h"

using namespace juce;

/** Forma Plugins runs in three ways: the menu bar app, one process for each
    open plugin, and a short-lived one that looks inside a new plugin. */
class FormaPlugins : public JUCEApplication
{
public:
    const String getApplicationName() override { return "Forma Plugins"; }
    const String getApplicationVersion() override { return FORMA_VERSION; }
    bool moreThanOneInstanceAllowed() override
    {
        const auto args = getCommandLineParameterArray();
        return args.contains ("--play") || args.contains ("--examine");
    }

    void initialise (const String&) override
    {
        const auto args = getCommandLineParameterArray();
        if (args[0] == "--examine")
        {
            Library::examine (File (args[1]), File (args[2]));
            quit();
            return;
        }
        if (args[0] == "--play")
        {
            MemoryOutputStream xml;
            PluginDescription description;
            const auto parsed = Base64::convertFromBase64 (xml, args[1]) ? parseXML (xml.toString()) : nullptr;
            if (parsed != nullptr && description.loadFromXml (*parsed))
                player = std::make_unique<Player> (description, args[2]);
            else
                quit();
            return;
        }

        PropertiesFile::Options options;
        options.applicationName = getApplicationName();
        options.folderName = getApplicationName();
        options.filenameSuffix = ".settings";
        options.osxLibrarySubFolder = "Application Support";
        settings = std::make_unique<PropertiesFile> (options);

        // Only someone already using this computer can pass an address here.
        StringArray allowed;
        for (int i = 0; i + 1 < args.size(); ++i)
            if (args[i] == "--allow")
                allowed.add (args[i + 1]);

        library = std::make_unique<Library> (*settings);
        door = std::make_unique<Door> (*settings, *library, allowed);
        if (! door->isListening())
        {
            AlertWindow::showAsync (MessageBoxOptions()
                                        .withIconType (MessageBoxIconType::WarningIcon)
                                        .withTitle ("Forma Plugins can't start")
                                        .withMessage ("Another app is using its connection. Restart this computer and try again.")
                                        .withButton ("Quit", 0),
                                    [] (int) { quit(); });
            return;
        }
       #if ! JUCE_LINUX
        icon = std::make_unique<Icon> (*this);
       #endif
        if (door->allowedSites().isEmpty())
            sayHello();
    }

    void anotherInstanceStarted (const String&) override
    {
        if (door != nullptr && door->allowedSites().isEmpty())
            sayHello();
    }

    void shutdown() override
    {
        icon.reset();
        door.reset();
        library.reset();
        player.reset();
        settings.reset();
    }

private:
    /** The menu bar icon on a Mac, or the notification area on Windows. */
    class Icon : public SystemTrayIconComponent
    {
    public:
        explicit Icon (FormaPlugins& a) : app (a)
        {
            Image picture (Image::ARGB, 36, 36, true);
            Graphics g (picture);
            g.setColour (Colours::black);
            // A plug: two pins, a body and its cable.
            g.fillRoundedRectangle (11, 3, 4, 11, 2);
            g.fillRoundedRectangle (21, 3, 4, 11, 2);
            Path body;
            body.addRoundedRectangle (7, 12, 22, 13, 5);
            g.fillPath (body);
            g.fillRoundedRectangle (16, 23, 4, 11, 2);
            setIconImage (picture, picture);
            setIconTooltip ("Forma Plugins");
        }
        void mouseDown (const MouseEvent&) override
        {
            PopupMenu menu;
            const auto sites = app.door->allowedSites();
            menu.addSectionHeader ("Forma Plugins " FORMA_VERSION);
            for (const auto& site : sites)
                menu.addItem ("Allowed: " + site, false, false, nullptr);
            menu.addItem ("Forget Allowed Websites", ! sites.isEmpty(), false, [this] { app.door->forgetSites(); });
            menu.addItem ("Look for Plugins Again", [this] { app.library->refresh (true); });
            menu.addSeparator();
            menu.addItem ("Quit", [] { quit(); });
           #if JUCE_MAC
            showDropdownMenu (menu);
           #else
            menu.showMenuAsync (PopupMenu::Options());
           #endif
        }

    private:
        FormaPlugins& app;
    };

    static void sayHello()
    {
        Process::makeForegroundProcess();
        AlertWindow::showAsync (MessageBoxOptions()
                                    .withIconType (MessageBoxIconType::InfoIcon)
                                    .withTitle ("Forma Plugins is running")
                                    .withMessage ("Go back to Forma and choose Connect. This app stays in the menu bar.")
                                    .withButton ("OK", 0),
                                nullptr);
    }

    std::unique_ptr<PropertiesFile> settings;
    std::unique_ptr<Library> library;
    std::unique_ptr<Door> door;
    std::unique_ptr<Icon> icon;
    std::unique_ptr<Player> player;
};

START_JUCE_APPLICATION (FormaPlugins)

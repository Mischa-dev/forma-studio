cmake_minimum_required(VERSION 3.22)

# Runs on the oldest Macs that still get browser updates.
set(CMAKE_OSX_DEPLOYMENT_TARGET "11.0" CACHE STRING "Minimum macOS version")
project(FormaPlugins VERSION 0.1.0 LANGUAGES C CXX)
if(APPLE)
  enable_language(OBJC OBJCXX)
endif()

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

# Set FETCHCONTENT_SOURCE_DIR_JUCE to use a copy that is already on disk.
include(FetchContent)
FetchContent_Declare(JUCE
  GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
  GIT_TAG ae9ad0d7bc5f7a96d11c69b23c1560132aadb99a # 9.0.7
)
FetchContent_MakeAvailable(JUCE)

juce_add_gui_app(FormaPlugins
  PRODUCT_NAME "Forma Plugins"
  COMPANY_NAME "Forma Studio"
  BUNDLE_ID "studio.forma.plugins"
  PLUGINHOST_AU TRUE
  MICROPHONE_PERMISSION_ENABLED TRUE
  MICROPHONE_PERMISSION_TEXT "A plugin you opened wants to use the microphone."
  # Lives in the menu bar, and opens when Forma asks for forma-plugins://
  PLIST_TO_MERGE "<plist><dict><key>LSUIElement</key><true/><key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>studio.forma.plugins</string><key>CFBundleURLSchemes</key><array><string>forma-plugins</string></array></dict></array></dict></plist>"
)
juce_generate_juce_header(FormaPlugins)
target_sources(FormaPlugins PRIVATE
  source/Main.cpp
  source/Door.cpp
  source/Library.cpp
  source/Player.cpp
  source/Socket.cpp
)
target_compile_definitions(FormaPlugins PRIVATE
  FORMA_VERSION="${PROJECT_VERSION}"
  JUCE_PLUGINHOST_VST3=1
  JUCE_WEB_BROWSER=0
  JUCE_USE_CURL=0
)
target_link_libraries(FormaPlugins
  PRIVATE
    juce::juce_audio_processors
    juce::juce_audio_utils
    juce::juce_gui_extra
  PUBLIC
    juce::juce_recommended_config_flags
    juce::juce_recommended_lto_flags
    juce::juce_recommended_warning_flags
)

# A tiny instrument with a known sound, latency and crash, used by the tests.
option(FORMA_PROBE "Build the test instrument" ON)
if(FORMA_PROBE)
  set(probe_formats VST3)
  if(APPLE)
    list(APPEND probe_formats AU)
  endif()
  juce_add_plugin(FormaProbe
    PRODUCT_NAME "Forma Probe"
    COMPANY_NAME "Forma Tests"
    PLUGIN_MANUFACTURER_CODE Frma
    PLUGIN_CODE Prb1
    FORMATS ${probe_formats}
    IS_SYNTH TRUE
    NEEDS_MIDI_INPUT TRUE
  )
  juce_generate_juce_header(FormaProbe)
  target_sources(FormaProbe PRIVATE probe/Probe.cpp)
  target_compile_definitions(FormaProbe PUBLIC JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0 JUCE_VST3_CAN_REPLACE_VST2=0)
  target_link_libraries(FormaProbe
    PRIVATE juce::juce_audio_utils
    PUBLIC juce::juce_recommended_config_flags juce::juce_recommended_warning_flags
  )
endif()

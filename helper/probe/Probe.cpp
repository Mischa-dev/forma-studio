#include <JuceHeader.h>

// A test instrument whose output is easy to predict. Notes play a steady tone
// that starts at full strength on its exact sample, delayed by a declared 100.
// Note 0 crashes, and note 1 outputs the song position it was given.
class Probe : public juce::AudioProcessor
{
public:
    Probe() : AudioProcessor (BusesProperties().withOutput ("Out", juce::AudioChannelSet::stereo()))
    {
        addParameter (level = new juce::AudioParameterFloat ({ "level", 1 }, "Level", 0.0f, 1.0f, 0.5f));
        setLatencySamples (delay);
    }
    const juce::String getName() const override { return "Forma Probe"; }
    void prepareToPlay (double r, int) override { rate = r; reset(); }
    void releaseResources() override {}
    void reset() override { note = -1; phase = 0; std::fill (std::begin (held), std::end (held), 0.0f); }
    using AudioProcessor::processBlock;
    void processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midi) override
    {
        auto next = midi.begin();
        const auto position = getPlayHead() != nullptr ? getPlayHead()->getPosition() : juce::nullopt;
        for (int i = 0; i < buffer.getNumSamples(); ++i)
        {
            for (; next != midi.end() && (*next).samplePosition <= i; ++next)
            {
                const auto m = (*next).getMessage();
                if (m.isNoteOn())
                {
                    note = m.getNoteNumber();
                    strength = m.getFloatVelocity();
                    phase = juce::MathConstants<double>::halfPi;
                    if (note == 0)
                        std::abort();
                }
                else if (m.isAllNotesOff() || (m.isNoteOff() && m.getNoteNumber() == note))
                    note = -1;
            }
            auto v = 0.0f;
            if (note == 1 && position.hasValue())
                v = (float) (*position->getPpqPosition() / 100.0);
            else if (note > 1)
            {
                v = (float) std::sin (phase) * strength * level->get();
                phase += juce::MidiMessage::getMidiNoteInHertz (note) * juce::MathConstants<double>::twoPi / rate;
            }
            std::swap (v, held[at]);
            at = (at + 1) % delay;
            for (int ch = 0; ch < buffer.getNumChannels(); ++ch)
                buffer.setSample (ch, i, v);
        }
    }
    bool hasEditor() const override { return true; }
    juce::AudioProcessorEditor* createEditor() override { return new juce::GenericAudioProcessorEditor (*this); }
    bool acceptsMidi() const override { return true; }
    bool producesMidi() const override { return false; }
    double getTailLengthSeconds() const override { return 0; }
    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}
    void getStateInformation (juce::MemoryBlock& data) override
    {
        juce::MemoryOutputStream (data, false).writeFloat (level->get());
    }
    void setStateInformation (const void* data, int size) override
    {
        if (size >= 4)
            *level = juce::MemoryInputStream (data, (size_t) size, false).readFloat();
    }

private:
    static constexpr int delay = 100;
    juce::AudioParameterFloat* level;
    double rate = 48000, phase = 0;
    float strength = 0, held[delay] {};
    int note = -1, at = 0;
};

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new Probe(); }

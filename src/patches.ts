import type { Track, Instrument, Wave } from './model'
interface Sound {
  name: string
  pack: string
  category: string
  instrument: Instrument
  tags: string[]
  patch: Partial<Track>
}
export const sounds: Sound[] = []

// Editor units are milliseconds for attack, decay and release, percentage for
// envelope levels, oscillator mix controls, filter emphasis and effects sends.
type Voice = [
  name: string,
  wave: Wave,
  attack: number,
  decay: number,
  sustain: number,
  release: number,
  hz: number,
  q: number,
  drive: number,
  room: number,
  echo: number,
  level: number,
  eq: [low: number, mid: number, frequency: number, high: number],
  tags: string,
]
function bank(instrument: Instrument, pack: string, category: string, rows: Voice[]) {
  for (const [name, wave, a, d, s, r, cutoff, q, drive, room, echo, volume, eq, tags] of rows) {
    const [eqLow, eqMid, eqFreq, eqHigh] = eq
    sounds.push({
      name,
      pack,
      category,
      instrument,
      tags: tags.split(' '),
      patch: {
        wave,
        attack: a / 1000,
        decay: d / 1000,
        sustain: s / 100,
        release: r / 1000,
        cutoff,
        resonance: q / 100,
        drive: drive / 100,
        reverb: room / 100,
        delay: echo / 100,
        volume: volume / 100,
        eqLow,
        eqMid,
        eqFreq,
        eqHigh,
      },
    })
  }
}

// prettier-ignore
bank('lead','Fluorescent','Leads',[
 ['Sugar Rush','sawtooth',7,155,68,132,6450,19,21,17,15,57,[-3,1,1300,-2],'hyperpop bright distorted pop'],
 ['Pearl Glass','triangle',12,280,57,330,8800,25,3,32,21,68,[-2,-1,650,3],'hyperpop glass airy soft'],
 ['Bottle Rocket','square',3,98,38,43,4500,24,7,9,11,49,[-5,-1,2400,-1],'8bit pixel arcade chiptune'],
 ['Satin Ribbon','sine',32,410,83,330,4600,7,12,27,12,70,[-1,2,930,1],'r&b soft silky flute'],
 ['Jet Stream','sawtooth',14,340,78,233,9300,11,13,24,22,54,[-2,-2,2800,0],'trance dance wide anthem edm'],
 ['Thin Ice','triangle',3,89,43,72,10400,31,31,4,3,56,[-4,2,2000,2],'electro techno cutting metallic'],
 ['Indigo Reed','square',29,330,78,200,1950,15,6,16,2,52,[-4,2,900,-2],'jazz funk warm woodwind'],
 ['Glider','sawtooth',58,410,62,420,3350,21,9,32,17,62,[-3,-2,580,2],'synthwave retro smooth'],
 ['Radio Ghost','sine',117,470,81,1200,3200,28,19,53,30,61,[-4,1,430,0],'ambient long cinematic dreamy'],
 ['Carbon Edge','sawtooth',6,93,69,85,2990,32,55,7,0,47,[-2,2,1450,-4],'industrial heavy rock metal'],
 ['Jump Rope','square',4,128,44,77,3600,18,21,15,6,46,[-4,1,680,1],'funk syncopated house dance'],
 ['Laser Tag','triangle',8,237,66,150,7150,26,38,13,27,55,[-2,2,1700,-1],'pop hyperpop electro echo'],
 ['Warm Air','sine',40,570,83,510,7800,14,4,40,4,71,[-3,-1,1700,4],'acoustic folk indie whistle'],
 ['Fuzzy Logic','square',5,71,56,105,1270,27,30,7,1,47,[-4,2,750,0],'garage dry rap lofi'],
 ['High Noon','triangle',21,196,68,134,5220,20,14,18,0,66,[-2,2,1100,2],'country pop clean'],
 ['Sonar Bell','sine',2,286,28,560,9350,12,8,31,38,70,[-3,-1,640,3],'dub reggae bell delay'],
])
// prettier-ignore
bank('bass','Sub Station','Bass',[
 ['Night Bus','sine',5,310,90,115,515,9,15,0,0,71,[2,0,500,-1],'808 sub trap deep'],
 ['Bungee','triangle',6,158,64,62,1450,21,25,2,0,66,[1,2,380,0],'pop hyperpop punchy rubber'],
 ['Overload','sawtooth',4,174,73,86,2380,19,54,0,0,56,[-1,2,750,-3],'hyperpop fuzz dirty electro'],
 ['Pressure Drop','sine',12,550,91,210,310,8,8,1,1,70,[2,-2,470,0],'dub reggae sub warm'],
 ['Pickguard','triangle',3,215,56,102,3200,10,19,6,0,69,[1,3,700,2],'bass guitar picked acoustic'],
 ['Chrome Thumb','square',2,97,29,44,2050,27,14,4,0,54,[-2,2,1400,2],'funk slap disco'],
 ['Rear Engine','sawtooth',9,190,53,60,890,31,26,0,0,62,[1,1,600,-2],'techno acid house driving'],
 ['Maple Neck','triangle',13,340,53,155,975,6,6,9,0,74,[1,2,290,-3],'upright jazz acoustic round'],
 ['Fader Eight','square',8,160,64,89,740,16,11,1,0,60,[0,-1,350,-3],'synthwave analog retro'],
 ['Asphalt','sawtooth',2,95,71,54,3140,24,67,1,0,53,[-2,2,1220,-3],'rock metal aggressive distorted'],
 ['Rip Current','triangle',35,500,85,420,610,17,20,16,7,60,[-1,2,430,-1],'ambient cinematic swell'],
 ['Hot Wire','sawtooth',4,85,31,39,1650,39,23,3,4,61,[-1,3,780,0],'trance elastic psy short'],
 ['Soft Serve','sine',24,250,68,82,880,13,9,0,0,74,[1,1,340,0],'r&b hiphop mellow smooth'],
 ['Warehouse','square',3,140,77,55,1190,29,34,1,0,52,[-1,1,500,-4],'ukg jungle dnb garage'],
 ['Log Drum','sine',2,176,20,146,1850,30,50,2,0,75,[2,3,400,1],'amapiano afro percussive'],
 ['Infrared','triangle',4,145,81,62,5150,9,39,0,0,63,[0,2,990,-1],'trap drill gritty edge'],
])
// prettier-ignore
bank('pad','Weather Systems','Pads',[
 ['Lenticular','triangle',225,440,76,1150,6200,9,5,43,13,64,[-4,-2,570,3],'air bright ambient'],
 ['Polaroid','sawtooth',167,380,64,730,2460,19,15,29,6,52,[-5,-1,670,0],'retro synthwave warm'],
 ['Daybreak','sine',430,810,89,1720,11600,12,7,46,4,66,[-6,1,1270,1],'acoustic ambient choir slow'],
 ['Cumulus','sawtooth',370,640,74,1380,3960,22,4,40,21,50,[-6,-2,1380,-1],'cinematic spacious strings'],
 ['Curtain Call','square',266,325,61,970,1220,10,2,25,3,44,[-5,1,950,-3],'vintage organ soul'],
 ['Frozen Lake','sine',97,730,57,1950,7100,31,21,54,26,52,[-4,2,1200,2],'cinematic glacial spacious'],
 ['Coral Reef','triangle',66,425,66,626,3790,22,15,34,30,60,[-4,1,470,2],'dub underwater ambient'],
 ['Sepia','sawtooth',185,600,50,590,1410,12,26,24,5,54,[-2,2,540,-4],'lofi vintage tape'],
 ['Solar Wind','sawtooth',49,265,69,450,7290,14,12,31,15,47,[-6,-3,3100,1],'edm anthem trance'],
 ['Northern Lights','triangle',590,860,87,2300,4100,23,12,57,19,55,[-5,-1,830,1],'ambient slow wide'],
 ['Velvet Room','sine',71,426,84,463,2610,8,24,28,4,63,[-2,1,690,-2],'r&b mellow jazz smooth'],
 ['Pollen','square',98,180,38,327,3290,28,7,18,21,42,[-6,-2,1730,1],'choppy hyperpop soft'],
 ['Flash Bulb','sawtooth',18,234,54,254,5300,26,19,22,3,45,[-4,-2,2200,-1],'hyperpop rhythm detuned'],
 ['Ghost Light','sine',810,550,94,2890,2240,7,3,61,32,56,[-5,2,540,-2],'ambient drone dronepad long'],
 ['Moonroof','triangle',140,305,79,665,8570,25,23,33,0,56,[-3,2,1130,3],'pop indie shimmering'],
 ['After Dark','square',350,558,70,1050,780,20,31,22,9,43,[-3,-2,620,-1],'dark industrial drone'],
])
// prettier-ignore
bank('pluck','Clockwork','Arps',[
 ['Marble Run','triangle',3,115,19,144,8500,24,8,22,18,73,[-3,1,920,3],'hyperpop glossy bright'],
 ['Dropper','sine',2,170,11,248,10900,10,23,31,26,74,[-4,2,1050,3],'water pop tropical'],
 ['Coin Slot','square',1,59,17,40,5500,17,12,3,5,50,[-4,-2,1900,0],'8bit arcade chiptune'],
 ['Mini Mallet','sine',4,92,22,102,4500,7,13,16,2,78,[0,2,750,2],'marimba afro acoustic'],
 ['Laced Up','sawtooth',5,137,17,79,2940,34,22,6,12,62,[-5,2,1700,-2],'techno acid house'],
 ['Dew Point','triangle',12,297,34,621,6170,17,3,49,34,70,[-4,-1,950,2],'ambient soft cinematic'],
 ['Side Street','square',8,123,13,106,1890,13,23,17,0,53,[-3,2,950,-2],'funk house stab'],
 ['Heat Haze','sawtooth',4,88,30,142,6710,25,5,28,25,58,[-5,-1,1700,-2],'trance sequencer dance'],
 ['Music Box','sine',1,270,7,570,13500,14,7,30,8,74,[-1,-1,780,5],'bell soft acoustic'],
 ['Fingerprint','triangle',6,115,31,110,3130,17,22,16,4,66,[-1,1,700,-2],'indie muted plucked'],
 ['Chipset','square',3,117,25,106,8600,7,28,13,19,45,[-7,-1,2900,0],'electro hyperpop buzzy'],
 ['Shut Eye','sine',16,148,36,330,2560,13,29,26,13,70,[1,0,960,-2],'hiphop muted lofi'],
 ['Tap Tempo','sawtooth',1,63,10,86,2250,38,49,5,14,58,[-6,2,920,-2],'industrial sharp pulse'],
 ['Tin Roof','triangle',3,222,14,168,10900,26,32,19,7,62,[-2,1,2240,4],'steelpan afro latin'],
 ['Mirage','sine',15,210,18,377,5000,9,12,42,42,68,[-4,2,460,2],'dub reggae delay'],
 ['Seesaw','sawtooth',7,234,26,194,1960,18,16,31,22,59,[-4,0,1700,1],'synthwave vintage analog'],
])
// prettier-ignore
bank('piano','Keybeds','Keys',[
 ['Upright Room','sine',5,350,78,461,11200,8,6,25,2,66,[0,-1,470,2],'piano acoustic clean upright'],
 ['Soft Pedal','sine',23,420,58,574,2170,15,8,31,3,69,[2,2,620,-3],'piano felt soft indie'],
 ['Bell Tines','sine',4,190,42,237,14400,17,14,19,8,63,[-2,2,2100,4],'electric ep bright pop'],
 ['Lounge Suit','sine',10,410,70,377,3200,19,21,20,3,60,[0,2,560,-3],'r&b jazz warm soul'],
 ['Tape Cabinet','sine',12,224,52,332,1350,26,33,14,6,57,[0,1,890,-5],'lofi hiphop dusty'],
 ['Ivory Hall','sine',14,573,81,1020,6100,5,5,46,12,65,[-3,-1,410,1],'piano classical cinematic'],
 ['Elastic Keys','sine',3,147,24,96,7400,22,28,11,1,63,[-2,3,1230,1],'funk stabs dance'],
 ['Night Bloom','sine',50,657,75,1430,4600,15,14,53,26,55,[-5,1,740,1],'ambient electric dreamy'],
 ['Basement Keys','sine',6,180,55,157,5700,19,45,14,0,59,[-1,2,1600,-1],'rock gritty keys'],
 ['Skylight','sine',7,335,67,374,13200,12,7,31,24,58,[-3,-1,970,3],'pop delay hyperpop'],
])
// prettier-ignore
bank('guitar','String Shop','Guitar',[
 ['Sitka Spruce','sine',3,238,51,347,12100,10,4,18,0,65,[1,-1,830,2],'acoustic steel string folk'],
 ['Cedar Nylon','sine',11,307,49,291,3260,6,4,21,0,67,[1,1,520,-4],'nylon acoustic jazz latin'],
 ['Bridge Pickup','sine',3,192,43,161,9230,25,26,14,6,60,[-3,2,1860,4],'electric guitar twang country'],
 ['Practice Amp','sine',4,316,76,308,3750,21,65,11,0,54,[-2,4,1050,-3],'electric rock distorted indie'],
 ['Carbon Stack','sine',2,231,87,138,4850,28,86,4,0,51,[1,-2,840,-2],'electric metal power punk'],
 ['Palm Mute','sine',3,82,15,55,2770,13,14,8,0,67,[-1,3,620,0],'funk muted acoustic'],
 ['Boardwalk','sine',8,273,58,450,7980,7,19,27,24,57,[-4,1,1670,3],'electric surf bright'],
 ['Paper Lantern','sine',18,365,61,530,4850,14,9,39,20,62,[-2,1,640,1],'acoustic indie airy'],
 ['Velour','sine',6,176,43,120,1750,23,37,14,1,61,[1,2,610,-4],'lofi jazz warm'],
 ['Swell Pedal','sine',98,425,73,1180,6100,10,35,54,35,54,[-5,2,1250,1],'ambient electric shoegaze'],
])
// prettier-ignore
bank('drums','Room Mics','Drums',[
 ['Velcro Kit','sine',6,175,80,95,16500,9,19,6,0,62,[1,1,1800,2],'hyperpop pop punchy'],
 ['Dry Booth','sine',6,119,73,69,15800,8,7,3,0,66,[0,1,2700,0],'acoustic dry folk'],
 ['Low Rider','sine',7,235,83,149,12700,10,20,5,0,63,[3,-2,510,-1],'808 trap hiphop'],
 ['Warehouse Kit','sine',6,154,67,84,18500,10,29,11,0,60,[2,-2,830,2],'techno house club'],
 ['Broken Tape','sine',12,139,64,117,4710,19,41,12,0,59,[1,3,870,-3],'lofi boom bap gritty'],
 ['Glass Room','sine',8,258,81,199,15500,6,12,25,5,61,[0,-1,670,1],'rock indie roomy'],
 ['Brushwork','sine',16,142,59,140,11600,7,3,19,0,63,[-1,1,640,-1],'jazz soft acoustic'],
 ['Pneumatic Kit','sine',6,96,66,67,13600,16,41,4,0,58,[2,1,1400,1],'dnb breakbeat jungle'],
 ['Sunset Kit','sine',6,117,76,91,17200,12,13,14,6,64,[1,2,1630,2],'latin afro tropical'],
 ['Sugar Tin','sine',6,84,54,55,14300,18,27,4,13,59,[-3,3,1850,4],'electro hyperpop percussion'],
 ['Stadium Kit','sine',6,271,86,211,14000,13,32,22,0,57,[2,3,1250,0],'rock punk metal heavy'],
 ['Submerged Kit','sine',14,250,64,262,5700,17,21,31,20,62,[1,-1,810,-1],'ambient dub spacious'],
])

import { factory } from './orbit/presets'
import { presetPatch } from './orbit/schema'
import { voices } from './monk/presets'
for (const { category, tags, preset } of factory) {
  const instrument: Instrument =
    category === 'Plucks' ? 'pluck' : category === 'Bass' ? 'bass' : category === 'Pads' ? 'pad' : 'lead'
  sounds.push({
    name: preset.orbit.name,
    pack: 'Orbit',
    category,
    instrument,
    tags,
    patch: {
      wave: 'sine',
      cutoff: 19000,
      resonance: 0.02,
      detune: 0,
      drive: 0,
      delay: 0.03,
      reverb: instrument === 'bass' ? 0 : 0.11,
      ...presetPatch(preset),
    },
  })
}
for (const { tags, preset } of voices)
  sounds.push({
    name: preset.monk.name,
    pack: 'MonkSynth',
    category: 'Voices',
    instrument: 'lead',
    tags: ['monk', 'monksynth', 'voice', 'vocal', 'choir', ...tags],
    patch: {
      wave: 'sine',
      cutoff: 19000,
      resonance: 0.02,
      detune: 0,
      drive: 0,
      delay: 0,
      reverb: 0.14,
      ...preset,
    },
  })

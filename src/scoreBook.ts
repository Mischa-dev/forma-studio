export interface Suite {
  name: string
  genre: string
  tags: string[]
  bpm: number
  key: string
  chords: string
  voicing: 'triad' | 'open' | 'ninth' | 'power' | 'sixth' | 'suspended'
  swing: number
  patch: number[]
  titles: string[]
  beat: string[]
  alt: string[]
  perc: string[]
  hook: string
  answer: string
  low: string
  high: string
  keys: string
  guitar: string
  arp: string
  pick: string
  pad: string
}
export const suites: Suite[] = []

// A score contains 12 roles, all written over the same changes. Each drum
// string holds hex positions for kick, backbeat, hats and a turnaround.
// In pitched parts digits are scale offsets, dashes tie, dots rest.
// A space between beats is for the player's eye only.
function suite(
  name: string,
  genre: string,
  tags: string,
  bpm: number,
  key: string,
  chords: string,
  voicing: Suite['voicing'],
  swing: number,
  patch: number[],
  titles: string,
  beat: string,
  alt: string,
  perc: string,
  hook: string,
  answer: string,
  low: string,
  high: string,
  keys: string,
  guitar: string,
  arp: string,
  pick: string,
  pad: string,
) {
  const score = (s: string) => s.replaceAll(' ', '')
  suites.push({
    name,
    genre,
    tags: tags.split(' '),
    bpm,
    key,
    chords,
    voicing,
    swing,
    patch,
    titles: titles.split('|'),
    beat: beat.split(' '),
    alt: alt.split(' '),
    perc: perc.split(' '),
    hook: score(hook),
    answer: score(answer),
    low: score(low),
    high: score(high),
    keys: score(keys),
    guitar: score(guitar),
    arp: score(arp),
    pick: score(pick),
    pad: score(pad),
  })
}

// prettier-ignore
suite('Candy Circuit','Hyperpop','glitch pop bubblegum bright',154,'F# minor','1637','open',-5,
 [0,0,2,9,3,0,2,9,1,12,6,9],
 'Sugar Static|Plastic Kick|Jawbreaker|Lemon Fizz|Broken Heart|Candy Floss|Pink Mirror|Turbo Pop|Gummy Bass|Iridescent|Six Strings|Foil Wrapper',
 '0368bd p4c 02468ace 7bef','0147abe s8 01235689bdef 36cf','02468ace 37af 5ed',
 '4--7 .92- 4-2. 0-2. / 7-9. a74- ...2 1--4','7.9. 4-5- .21- 2---','0--. 0.7. 0--4 .p4.','0.07 .0-4 7..0 .4n.',
 '0--. .1-. 2.2. .0--','0-xx .1x. 0.xx .1--','0247 9472 4.72 9794','0.4. 27.9 4..2 7.4.','0--- ---- .1-- ----')
// prettier-ignore
suite('Front Porch','Acoustic','folk songwriter mellow unplugged',92,'G major','15411645','open',6,
 [12,1,4,0,0,8,1,6,7,2,1,1],
 'Sparrows|Floorboards|Worn Frets|Porch Keys|Sunday Strum|Clothesline|Second Cup|Brush Shuffle|Old Maple|Window Light|Cottonwood|Jar Shaker',
 '06a r4c 0268ae 3b','028b s4c 02468ae 679e','0268ae 4c 3b7',
 '2--- 4-5- 7--- 4-2- / 4-2- 1--- 0--2 ..4-','4.2. 1-0- b--- 0---','0--- --.. 4--- --.n','0--- 2-4- 7--- 4-n.',
 '0--- --1. .2-- --1.','0--- 1.1- .1.- 01.-','0.2. 4.72 .4.2 4.7.','0.4. 2.7. 4.9. 2.4.','0--- ---- ---- ----')
// prettier-ignore
suite('Crash Override','Hyperpop','glitchcore digicore punk distorted fast',172,'C# minor','61456137','power',0,
 [2,9,15,8,4,10,9,7,2,11,3,0],
 'Game Over|Frenzy Kit|Bit Crusher|White Noise|Crash Chords|Race Start|Last Life|Midair Flip|Reset Button|Ghost Runner|Power Lines|Loose Coins',
 '02368ae s4c 01246789acef 7bdf','03589b p8 02356789bcdef 6bde','0135789abcef 268b 4cf',
 '77.4 2-04 79.7 a-94 / 97.4 .772 0--. 2.47','22.. 4-97 .4.2 1-b.','007. 0-7. 0.47 0-7n','0-7. .02. 440. 70.p',
 '0.0. 0--- .22. 1-1.','0xx0 x.0x 0-00 xx0.','9794 7274 2.47 94.7','00.4 2.7. 4.02 447.',
 '0--. 1--. 0-1. 2---')
// prettier-ignore
suite('Open Windows','Indie Folk','acoustic fingerstyle organic indie',104,'D major','14516451','sixth',10,
 [14,6,7,1,0,9,0,1,4,14,7,6],
 'Birdcall|Footsteps|Garden Gate|Faded Linen|Easy Morning|Feather Trail|Northbound|Kitchen Table|Blue Bicycle|Woven Air|Oak Leaves|Rain Stick',
 '08a r4c 248ace 6ae','0368a s4c 02468ace 3bde','0268ace 37b e6',
 '0-24 --.. 5-4- 2--- / 7-4- --2. 1--- 0-2-','..74 5-2- 0--. 1-2-','0--- 4--. 0--- 2--n','0-2. 4-7. .40- 2-bn',
 '0--- ---- 1--. .0-.','0-1. .1-1 0--- .1.1','2.4. 7.94 2..7 4.9.','0.7. 42.4 7.4. 9.42',
 '0--- ---- ---- .1--')
// prettier-ignore
suite('Mirror Ball','House','deep house dance piano club disco',124,'A minor','1647','ninth',-17,
 [10,3,6,6,5,4,3,0,5,4,2,8],
 'Lift Me Up|Main Floor|Spring Bass|Piano Anthem|Cutaway|Night Shift|Cab Fare|Club Edit|Square Bounce|Blue Smoke|Street Cab|Headlights',
 '048c p4c 26ae 7bf','048cef s4c 02356789abde 369b','12679abe 35bd 08cf',
 '..47 .9-7 ..4- .24. / ..97 .4-- .2.4 2-0.','7-.. ..94 5-7. .4--','..0- ..0. ..0- .74.','0.74 ..0- .07. ..4.',
 '..0- .1-. ..0. .1--','..1. ..10 ..1. .01.','..47 ..79 ..42 .742','0.42 .724 .7.4 ..92',
 '..0- --1- --0- --1-')
// prettier-ignore
suite('Monorail','Techno','minimal acid dark warehouse industrial',138,'D minor','11161115','suspended',-7,
 [5,3,11,8,5,12,4,7,6,15,8,3],
 'Acid Signal|Concrete|Piston|Wire Chord|Ratchet|Pulse Width|Low Voltage|Steel Press|Turbine|Tunnel Lights|Steel Cable|Pressure Valve',
 '048c s4c 12679ade 3abf','0468c h4ac 024568acef 359bd','1235679abdef 07d 46ae',
 '0.70 .02. 70.4 .02. / 004. 7.42 0... .002','..4. .0.1 ..7. 0..2','.00. ..04 .00. 4.0.','0..0 0.70 .04. 0.70',
 '0... ..1. .0.. .2-.','x.0x .x0. x0x0 .1x.','0701 0.74 107. 0107','0.02 ..40 .72. 0.42',
 '0--- ---1 ---- --..')
// prettier-ignore
suite('Arcade Sunset','Synthwave','retro 80s outrun cinematic analog',112,'E minor','16751673','open',0,
 [7,5,8,2,6,15,9,3,2,1,9,9],
 'Interstate|Laser Kit|Eight Cylinders|Magenta|Chrome Dreams|Vector Run|Passenger|Neon Fill|Speedway|Distant Hills|Tail Lights|Cassette Clicks',
 '068a s4c 02468ace 79de','024689c h4c 012468abce 37bf','023678abe 49c 7df',
 '4--- --5- 7-9- 7--- / 9--7 4--- 7--. .5-4','..2- 4-21 0--. 4---','0.7. 0.7. 0.74 0.7.','00.7 .4.7 00.7 .4.n',
 '0--- .1-- 0--- .2--','0--- ..1. ..01 .1-.','0247 9742 0479 7424','0.4. 97.4 2.7. 4.2.',
 '0--- ---- 1--- ----')
// prettier-ignore
suite('Night Ferry','Trance','euphoric progressive edm uplift',140,'B minor','64156417','open',0,
 [4,3,11,9,6,7,5,9,8,8,9,3],
 'Rise Again|Afterhours|Wake Runner|First Light|Glare|Skyline|Departure|Lift Off|Side Pulse|Horizon|Over Water|Air Brakes',
 '048c p4c 26aef 0367','048c s4c 0123456789abcdef 357be','2367abef 48c 36bf',
 '7--. 947. 9--a 94-- / 9.74 .742 4--- 2--4','4.2- 4.72 4.2- 9.72','.000 .000 .004 .00n','..0. .70. .70. .07.',
 '..1- ..0- ..2- ..0-','0.1- .1.. 0.11 .10.','0749 2749 0749 2747','0.27 .42. 9.47 2.47',
 '0--- ---- --1- --2-')
// prettier-ignore
suite('Tide Pool','Ambient','cinematic atmospheric meditative space',74,'C major','13561452','ninth',8,
 [8,11,10,7,9,5,5,6,3,9,7,11],
 'Far Shore|Low Tide|Undertow|Coral Keys|Sea Glass|Phosphor|Lighthouse|Driftwood|Sea Floor|High Clouds|Moon Tide|Sand Grains',
 '0b r8 26e 7','08 h6e 046ab 5df','047ce 2a 7f',
 '7--- ---- ..4- ---- / 5--- ---- 2--- ----','..2- --.. 1--- ---4','0--- ---- ---- --4.','0--- --.. 4--- 2---',
 '0--- ---- ---- ..1.','0--- ---- ..1- ----','0--. 47-- .2-- --9.','0--- .24- ---- 7---',
 '0--- ---- ---- ----')
// prettier-ignore
suite('Solar Flare','Future Bass','edm pop electronic festival chopped',146,'A major','61546154','sixth',-8,
 [11,0,1,9,2,1,2,9,0,12,6,0],
 'Prism Hook|Festival Kit|Gravity|Chord Chop|Coral Strings|Drops|Rainbow Bridge|Light Speed|Heavy Water|Day Glow|Half Prism|Glitter Hats',
 '036b p8 024689ace 7df','02578bd s48c 023567abe 149af','012468bce 37b 59d',
 '7--9 7.4. 2--4 5-4. / 4--2 1-04 .77. 9--4','4.9- .72- .4.2 0-2.','0--- ..4. 0--- .27n','00.. 4-0. 7--- 0.4.',
 '0-1. ..0- 1--- .2-.','0-.1 ..0- 1.1. .01.','479. 72.9 .47. 2.7.','02.4 .9-7 42.7 .4.9',
 '0--1 --0. 1--. 2---')
// prettier-ignore
suite('Solder','Electro','breaks robot chiptune funky synth',126,'C minor','1417','triad',-11,
 [2,9,13,6,5,2,8,7,5,11,2,9],
 'Robot Talk|Break Circuit|Motor Bass|Relay|Sparks|Eight Bits|Dial Tone|Split Beat|Capacitor|Current|Patch Cable|Loose Wires',
 '037ab s4c 02689ce 5bf','0146aef p4c 013678ade 3bdf','0135678ce 24bf 6da',
 '07.4 .27. 0.7. 42.1 / 2-07 .9.7 40.. .72.','..9. 94.7 2..4 .7.4','0.74 .0-- 7.04 ..7.','0..7 47.0 .07. .2.0',
 '0..1 ..2. 0... .10.','0..x .1x. 01x. .x1.','0707 2407 .42. 9421','04.7 .4.2 70.2 4..7',
 '0-1. ..2- ---0 -1..')
// prettier-ignore
suite('Underpass','Trap','808 trap hiphop rolling dark',142,'G# minor','1165','triad',-9,
 [13,2,0,4,8,11,3,7,15,7,6,2],
 'Shadows|Corner Pocket|Long 808|Back Alley|Rusty Wire|Trap Bells|Low Profile|False Start|Sub Answer|Black Velvet|Ghost Pick|Rattle Roll',
 '036ab p8 024689acdef 67e','057ace s8 01246789abcde 4bdf','02456789adef 3bc 67f',
 '4--. 2.4b 0--- ..24 / 7..4 2--. 0--- .1b.','0--- ..1. .2-4 ..7.','0--- --7. ..0- --bn','0--7 .7.4 0--- .02n',
 '0--- ---- ..2. .1--','0--. .x.1 .... 0-1.','4..7 .9.7 4.21 ..0.','02.4 2.7- ..4. .92.',
 '0--- ---1 .0-- ---2')
// prettier-ignore
suite('Cold Front','Drill','uk drill 808 sliding dark',144,'D# minor','1615','power',-22,
 [9,7,15,1,3,8,4,2,13,15,8,7],
 'Distant Siren|Late Turn|Low Slide|Shutters|Chain Link|Hollow Bell|Blue Tint|Stutter Step|Crosswind|No Streetlights|Barbed Wire|Skipping Hats',
 '039ae s8 0134679acdf 25b','057ad p4e 0245679abdef 68c','0135679acde 48b 6af',
 '0--- .b0. .4-2 ---1 / 4--- ..0. 2-b. 0--b','..7- 4.2. 1--- .2.b','0--- ...7 .00- -.4n','0--- .7.0 .b4. 70.n',
 '0--. .... 1--. .0--','0--- ..x1 ...x .01-','7.74 2..1 04.. 72.b','0.47 .2b. 02-- ..42',
 '0--- ---- ---- 2-..')
// prettier-ignore
suite('Sample Counter','Hip Hop','boom-bap hiphop classic swing dusty',91,'F minor','1465','ninth',-21,
 [13,4,12,4,8,11,3,1,7,7,5,4],
 'Freestyle|Boom Bap|Basement Bass|Dusty Crates|Groove Cut|Turntable|Last Train|Pocket Break|Bass Check|Room Tone|Worn Groove|Needle Drop',
 '067a s4c 02468ace 3be','039ab s4c 02678abce 6ef','02568acd 37c 6ab',
 '..42 0--- .4-2 1.0. / 4--- .2-4 ..02 4--.','7-.. ..4. 5-4- .21.','0--- .40. ..7- 4--.','0-2. .4.7 0..2 .b0.',
 '0--. ..1- ...0 --.1','x..1 ..0. x.x1 ...0','4..7 .24. 97.4 2..0','0-2. 47.. .4.2 0.7.',
 '0--. ..1- ---2 ----')
// prettier-ignore
suite('Study Hall','Lo-fi','lofi hiphop chill mellow vintage',78,'F major','3625','ninth',-18,
 [3,4,7,4,8,11,1,6,12,10,1,4],
 'Scribble|Pencil Beat|Soft Bass|Tape Chords|Sepia Strings|Watermark|Margin Notes|Paper Drums|Coffee Grounds|Warm Desk|Bent Page|Tea Spoon',
 '068 s4c 0248ace 3a','039a r4c 0268ae 7be','0258ae 4b 69e',
 '2--- 4--. .5.4 2-0. / 4--- --.2 0--- ...2','.... 79-4 --.2 10--','0--- --4. 7--. .2n.','0--. ..21 0-.. 4-b.',
 '0--- ..1. 2--. ..0-','0-x. .1.. 0--x .1..','0.27 ---4 2.4. 9...','0..4 2-7. .9.4 7.2.',
 '0--- ---- 1--- 2---')
// prettier-ignore
suite('Late Checkout','R&B','rnb alt soul contemporary smooth',84,'C# minor','14671365','ninth',-14,
 [3,2,12,3,6,1,7,0,3,10,8,8],
 'Room Service|Soft Snap|Midnight Bass|Amber Tines|Hotel Pool|Drip Line|Missed Call|Last Dance|Velvet Low|Soft Focus|Blue Hour|Balcony',
 '068b p4c 0268abe 3f','039b p8 02468acde 7bef','026789ade 3b 15cf',
 '...4 5--7 ---5 42-- / 4--7 .9-7 --.. 42-b','4--- ...9 74-- .2-4','0--- --.0 4--. 27.n','0-4. .72- --40 ..bn',
 '0--- -.1- ..2- --0.','..0- .1x. .1-- ..x1','2--4 .79. 42-0 ..2.','0.47 2--- ..97 .4-2',
 '0--- --1- --2- ----')
// prettier-ignore
suite('Velvet Rope','Neo Soul','soul jazz r&b rnb smooth funk',89,'A major','73625164','ninth',-24,
 [6,6,7,3,8,9,4,4,5,4,5,1],
 'Stay Awhile|Laid Back|Walking Home|Silk Chords|Muted Gold|Drop of Honey|Reply All|Feather Kick|Low Conversation|Sunday Best|Cedar Pick|Handclaps',
 '03a s4c 024678ace 6fb','06789d r4c 02689abce 37f','0368ace 27bd 69c',
 '2-4. .57- .94. 2--b / 7--- .9.7 .24- 5.42','..9- 742. 4--- --12','0--- .2.4 7--0 .4bn','0.40 ..27 ..4. 20.n',
 '0--. 1... .2-1 .0--','0.x1 ..x. .1.x 0-1.','4.2. 7--9 4.7. 12-4','0--4 .729 ..42 7.4.',
 '0--- -.1- --0- .2--')
// prettier-ignore
suite('Night Market','UK Garage','ukg uk garage two-step shuffle bass',132,'A minor','14751463','sixth',-28,
 [10,7,13,6,5,6,2,3,1,6,6,7],
 'Two Step|Skippy Kit|Bass Organ|Chopped Keys|Switchblade|Phone Booth|Corner Shop|Downstairs|Rubber Sole|Night Air|Raincoat|Loose Change',
 '06a p4c 23678abe 3bdf','037be s4c 02679ace 5bde','123679abe 4cf 58b',
 '4..7 .94. .72. 1.4. / ..94 ..27 4-.2 .40.','..2. 7.4- .2.7 .9-4','0--. ..47 .0-- ..4.','..07 .0.4 .7-2 .0.7',
 '..0. .1.2 ...0 .1-.','..01 .x1. .01. .x1.','..74 2.40 ..97 42.1','04.. 27.4 .2.7 ..49',
 '...0 --1. ..2- ---1')
// prettier-ignore
suite('City Limits','Drum & Bass','dnb drum and bass d&b liquid jungle breaks fast drumandbass',174,'E minor','61471635','ninth',0,
 [4,7,13,3,7,7,9,3,15,3,6,7],
 'Flight Path|Liquid Break|Reese Line|Glass Station|Tracksuit|Countdown|Night Drive|Roller|Subway Bass|Open Sky|Headphones|Ghost Snare',
 '0a s4c 02468ace 37bd','037a s4c 0124678abcef 69df','0234678abcef 59de 37b',
 '7--- .9-7 4--2 4--- / 4--. 7--- .9-7 2--4','0--2 4--- .7.a 9-7.','0--- --4. 7--n ..4.','0--0 .7-- ..04 -2.7',
 '0--- --1. ..0- --2.','0... ..1- 0..1 .1--','0247 9742 0794 7924','0.2. 4.79 4..2 .470',
 '0--- ---- 1--- --2-')
// prettier-ignore
suite('Cut & Splice','Breakbeat','jungle breaks rave bigbeat chopped',151,'F minor','11371546','triad',-6,
 [5,7,2,8,3,12,6,4,13,11,5,7],
 'Tape Stop|Chopped Break|Floor Rumble|Rave Keys|Concrete Surf|Rewind|Double Take|Reverse Step|Skate Bass|Siren Pad|Half Pipe|Tin Roof Hats',
 '036a s4c 01246789abce 79ef','068bd h4bc 024579acdf 37ae','012356789adef 4bc 79ef',
 '07.. 707. .24. 70.4 / 4.47 ..02 4-7. .0.1','..42 047. 4..7 .142','0.70 ..4- 7.00 .4.n','0--. 74.7 0..0 27-4',
 '0.0. .1-. ..20 ...1','0x.. 01.0 .1x. 01..','0.42 7407 0472 0.77','04.2 7..0 4.42 .970',
 '0..1 --0. 2--. .1--')
// prettier-ignore
suite('Golden Hour','Afrobeats','afropop afro dancehall sunny',106,'B major','45164513','sixth',-13,
 [14,8,1,2,5,13,3,0,14,14,1,8],
 'Call Me|Palm Beat|Sunlit Bass|Bright Keys|Palm Fronds|Raindrops|Dancing Shoes|Drum Circle|Low Tide Bass|Heatwave|Golden Strings|Bell Pattern',
 '069 r3c 02468ace 7ab','057a p3bc 02689ace 36ef','02689ace 36af 58bd',
 '4.42 .0-2 .4-7 ..54 / 7.4. .2.0 2-24 ..0.','..27 .4.2 0-.4 2..7','0--0 ..4. .0-2 ..4.','0..7 .0.4 ..27 .0.n',
 '0..1 ..2. .0-. 1..1','0.x1 .x0. .1x. 01.1','4.07 4.27 ..42 .704','024. .729 .427 ..42',
 '0--- 1--. ..0- ---2')
// prettier-ignore
suite('Midnight Terrace','Amapiano','south african deep house log drum',113,'A minor','14671465','ninth',-20,
 [15,8,14,3,5,3,2,3,0,6,1,9],
 'Terrace Whistle|Soft Four|Log Drum Bounce|Deep Tines|Offbeat Pluck|Chime Dance|Roof Keys|After Midnight|Log Roll|City Haze|High Strings|Shaker Line',
 '048c r7b 01245689acde 36f','048ac p4c 1235679abdef 36bf','0123456789abcdef 36bf 5ac',
 '..4- .7-- .5.4 ..2. / ...7 94-- ..2. 4-20','0-.. .24. .9-4 .7.2','..0. ..07 ..4. .0.7','0..0 .7.0 .4.7 020.',
 '..0- --1. 2--. ..1.','..0. 1..x .10. ..1.','0..4 ..29 4.7. ..24','04.. .2.4 7.94 .42.',
 '0--- --.. .1-- --2-')
// prettier-ignore
suite('Malecón','Reggaeton','latin urbano dembow reggaetón dance',96,'D minor','6175','triad',-4,
 [11,8,0,6,1,1,0,2,15,0,6,8],
 'Luna Llena|Dembow|Bajo Largo|Calle Keys|Costa|Mariposa|Sonrisa|Doble Paso|Bajo Corto|Cielo|Brisa|Madera',
 '048c s36be 0268ace 7af','0478c p36be 013678acef 25ad','02468bde 36be 79f',
 '7.7- ..4. 2--4 ..52 / 4--. ..2. 0--7 ..42','2--. .4.7 9.7. 4--2','0--. ..0- 4--. ..0-','0.07 .4.. 0.47 ..0n',
 '0--1 ..2. 0..1 ..2.','0-.1 ..0- 1-.1 ..0.','7.42 ..07 4.29 ..47','04.2 ..47 .4.9 ..42',
 '0--- ---0 ---- 1---')
// prettier-ignore
suite('Sound Yard','Dub','reggae dub roots delay bass',76,'D major','14151541','sixth',14,
 [15,11,3,6,5,14,3,8,12,6,6,11],
 'Island Echo|One Drop|Deep Roots|Bubble Keys|Skank Guitar|Echo Chamber|Yard Piano|Steppers|Bass Answer|Long Delay|Coconut Pick|Rim Echo',
 '8 r8 0268ace 4ae','048c s8 02468acef 36bd','02468ace 68e 3ad',
 '..4- ---2 0--. .4-- / ..7. .5-4 2--- .0--','0... 24.. ..74 2---','0--- 0-2- ..4. 2--.','..0- 4-2. 0--- ..7.',
 '.0.1 .0.1 .0.1 .0.1','..1. ..1. ..1. ..1.','..4. .2.7 ..2. ..40','02.. 4..7 ..24 7...',
 '0--- ---1 ---- ----')
// prettier-ignore
suite('Copacabana','Bossa Nova','latin brazilian jazz nylon acoustic',126,'F major','16257361','ninth',4,
 [6,6,7,3,1,3,0,8,4,10,1,6],
 'Seaside Walk|Soft Bossa|Rio Bass|Ivory Clave|Nylon Breeze|Sun Flecks|Postcard|Carnival Ride|Bajo Suave|Sunset Canopy|Quiet Veranda|Side Stick',
 '068e r036ae 02468ace 279','078e r0368c 02468ace 25bf','02468ace 036ae 7bf',
 '..47 9-7- .5-4 2-1- / 2--4 .54- --21 0---','4-5. .2-1 0--- ..24','0--- --0. 4--- --4.','0--. 2.04 7--. 42.b',
 '0..1 ..2- ..1. ..0.','0..1 ..0. 1... 01..','0.42 .794 2..4 97.2','0..4 ..72 4..9 .427',
 '0--- 1--- ---- 2---')
// prettier-ignore
suite('Barrio Brass','Salsa','latin clave montuno tropical',182,'C major','14515415','sixth',0,
 [10,8,4,6,1,13,0,6,7,4,2,8],
 'Cross Step|Clave Groove|Tumbao|Montuno|Terrazas|Pajarito|Rumba Keys|Campana|Walking Fifths|Night Plaza|Tres Pattern|Clave 3-2',
 '068e r036ac 02468ace 7bf','036ae s48c 02689ace 137b','02468ace 036ac 7be',
 '.47. 9-7. .54. 2--4 / .97. 4--2 0..2 4.72','2.4. ..79 7-4. .2.1','..4- --0- ...4 ..n-','0--4 ..0. ..2- 4-n.',
 '0..1 ..01 ..2. 0.1.','0..1 ..1. 0..1 .01.','04.7 ..42 7..4 92.4','0.42 .749 7.42 .427',
 '.0-- --1- ---2 --1-')
// prettier-ignore
suite('Summer Pool','Tropical House','dance pop marimba beach edm',112,'E major','15641546','triad',8,
 [1,8,1,9,0,1,2,3,6,0,6,8],
 'Poolside|Day Party|Sunscreen|Holiday Keys|Aloha|Palm Bells|Warm Water|After Sun|Diving Board|Soft Clouds|Lanterns|Parasol',
 '048c p4c 26ace 3af','0368b p4c 024678ace 5ad','02678ace 49bf 36e',
 '4--. 7-42 ..4- 7-9. / 9-7. 4--2 0..4 2.10','..7- .42- 0--4 2.0.','..0- .4.0 ..7. .40.','0--7 ..4. .07. 4..n',
 '0--. ..1. .0-- .1-.','0-1. ..01 .1.. 0-1.','7.42 7..9 .4-2 0.4.','0..4 .7.9 42.. .247',
 '0--- --1. 2--- --1-')
// prettier-ignore
suite('Saturday Shoes','Disco','nu disco dance strings funk',119,'G minor','14736251','ninth',-8,
 [6,3,5,6,5,6,2,8,8,3,2,9],
 'Boogie Line|Dance Shoes|Octave Disco|Studio Keys|Mirror Funk|Champagne|Disco Tines|Glitterball|Spring Heel|String Sweep|Silver Strap|Tambourine',
 '048c p4c 0123456789abcdef 7bf','0468ac s4c 02678abe 39ef','012456789abdef 37bf 69e',
 '0.24 77.4 2-45 ..74 / 2.47 ..97 4-24 7--4','7..4 .72. 4-2. .1-0','0.74 0.7. 0.74 2.7.','0.70 4.70 2.74 .70n',
 '0.1. ..01 0..1 .2.1','x01x .1x1 0x1x .1.1','0747 2747 0747 2947','04.7 .2.7 47.9 .72.',
 '..0- --.1 2--- .1--')
// prettier-ignore
suite('Pocket Change','Funk','funky electric guitar slap groove soul',103,'B minor','14171345','sixth',-15,
 [10,1,5,6,5,6,3,4,4,4,2,8],
 'Quick Step|Grease Kit|Thumb Pop|Clav Stabs|Chicken Scratch|Pinball|Pocket Piano|Drum Break|Muted Slap|Rotary Air|Fretboard|Cowbell',
 '0369b s4c 012456789abdef 7af','0578ae s4c 0235678acde 369bf','01236789abce 458d 7af',
 '02.4 .7.2 ..4. 7.04 / 7..4 2.02 7.4. .1.4','..7. 42.0 .24. .701','0.07 .4.2 .07. 40.p','07.4 ..07 4.27 .b0.',
 '0.1. .20. .1.0 ..2.','x0x1 .xx1 0.1x .x01','0.47 .027 .492 .7.4','07.4 20.7 .47. 4.02',
 '0-.. .1-- 0--. ..2-')
// prettier-ignore
suite('Blue Note Club','Jazz','swing trio bebop acoustic upright',132,'Bb major','36251725','ninth',30,
 [6,6,7,3,1,3,0,1,4,10,8,6],
 'Late Set|Ride Swing|Walking Bass|Drop Two|Comping Guitar|Mallet Solo|Blue Notes|Trading Fours|Approach Walk|Smoky Lounge|Archtop|Brush Taps',
 '08 r4c 0468ce 37be','069 s4c 02468ace 3abf','0468ce 4c 269e',
 '.24. 7-9- .74. 2--b / 0.2. 4--2 1-0- .b.0','4-2. .12. 4--7 .9-4','0--- 2--- 4--- n---','0--- 4--- 2--- b-n-',
 '0-.. ..1- ..2. ..0-','0... .1.. 0..1 ..0.','0.24 7-94 2.4. 9-74','0.2. 4.97 42.7 ..24',
 '0--- ---2 1--- ----')
// prettier-ignore
suite('River Road','Blues','shuffle roots guitar americana swing',96,'E major','11441154','sixth',32,
 [14,5,4,8,2,9,0,1,7,4,3,5],
 'Harmonica Bend|Barroom Shuffle|Loping Bass|Roadhouse Keys|Boogie Guitar|River Run|Bent Ivory|Backbeat|Roots Walk|Warm Cabinet|Bottle Neck|Foot Tap',
 '0268ae s4c 02468ace 36df','048ae h4c 0468ace 7bef','02468ace 4ce 3bf',
 '0--2 .4-5 4--- ..20 / 7--5 4-2- .42. 0---','..24 --2. 1--- 0--b','0-4- 5-4- 0-4- 5-4-','0-2- 4-5- 6-5- 4-2-',
 '..0. 1--. ..1. 2--.','0.0. 1.0. 0.0. 1.0.','0.4. 5.4. 7.4. 2.4.','0.4. 5.47 0.4. 52.4',
 '0--- 1--- 0--- --1-')
// prettier-ignore
suite('Little Theatre','Indie Rock','indie rock alternative guitar band',128,'A major','15641451','open',0,
 [14,5,4,0,3,9,1,10,9,14,6,1],
 'Sing Along|Live Room|Flatwound|Red Curtain|College Radio|String Lights|Piano Outro|Stage Dive|Drive Home|Late Rehearsal|Corner Amp|Crash Taps',
 '068a s4c 02468ace 7def','02368ab h4c 0268ace 5bdef','02468ace 3bcf 6ade',
 '4--- 2-04 --7- 4--- / 7-74 2--- --1- 2-0-','0-.. 2--4 .57- --42','0-0. 0-4. 7-4. 0-2.','0.00 4-7. 0-04 7-bn',
 '0--- --0. 2--- ..1.','0-01 .1.1 0-01 .1-1','4.74 2.0. 4.2. 7.9.','0.2. 47.2 4.7. 24.7',
 '0--- ---- 2--- .1--')
// prettier-ignore
suite('Static Youth','Pop Punk','punk emo rock power guitar fast',176,'D major','15644156','power',0,
 [9,10,9,8,4,10,0,5,2,12,3,10],
 'Summer Break|Skate Kit|Downstroke Bass|Garage Keys|Power Chords|Sugar Amp|Teen Anthem|Double Time|Pick Attack|Rooftops|Practice Room|Punk Hats',
 '02368a s4c 02468ace 79def','0478ac s26ae 01245689acde 3bdef','024678acef 4cd 79bf',
 '0-0- 2-4- 7--4 2-1. / 7-94 7--4 2-0- 1-20','7-.. 4-24 --21 0---','0-0- 0-0- 0-0- 4-n-','0.00 0.00 7.00 4.0n',
 '0--- 1-1- 0--- 2-1-','0.0. 0.00 0-00 0.1.','0.07 4.07 0.02 4.07','0.47 0.42 0.47 2.04',
 '0--- --1- 0--- --2-')
// prettier-ignore
suite('Ironworks','Metal','industrial metal heavy distortion rock',158,'E minor','11261175','power',0,
 [9,10,9,8,4,12,8,7,2,15,4,10],
 'Black Steel|Double Kick|Ratchet Bass|Hammer Keys|Palm Chugs|Carbon Arp|Static Piano|Half Time|Drop Tune|Foundry|Wire Tension|Cymbal Grind',
 '01236789abef s4c 02468ace 7bdf','036789abce h8 048ce 3bdef','01246789abce 48c 9bdef',
 '00.1 00.4 7--2 1-0. / 00.4 2.1. 00.7 4-10','4--- ..2- 14.2 0-..','0000 .00. 0000 .04n','0.00 10.0 4.00 0.1p',
 '0-.. 0... 2--. 1-..','0xxx .xx0 0xxx .x01','0104 0107 0104 0210','00.4 10.4 00.7 1.40',
 '0--- ---0 --2- ----')
// prettier-ignore
suite('Orange County','Country','americana folk country rock acoustic',116,'G major','14511645','triad',10,
 [14,1,4,0,0,8,2,5,7,2,2,1],
 'Highway Song|Boot Heel|Two Beat|Honky Tonk|Campfire|Fireflies|Nashville Keys|Train Beat|Easy Rider|Hay Field|Flat Pick|Rim Shuffle',
 '08 s4c 02468ace 2aef','028a r4c 01245689acde 36bf','02468ace 4ace 27bf',
 '2-40 2--- 4-57 --42 / 7--5 .42- 0--- 2-4-','4.5- 7.42 1--2 0---','0--- .... 4--- ..2.','0-2. 4--2 7-4- 2-n.',
 '0... 1--. 0... 1.1.','0--- 0101 0--- 01.1','0.24 7.42 4.72 4.2.','0.42 7.24 4.72 9.42',
 '0--- ---- --0- ---2')
// prettier-ignore
suite('Cloud Atlas','Cinematic','orchestral film trailer soundtrack classical',88,'D minor','16351467','open',0,
 [8,11,10,5,9,5,7,5,9,3,7,11],
 'Last Flight|Big Drums|Cello Pulse|Overture|Bright Trail|Ostinato|End Credits|Chase Scene|Low Strings|Distant Choir|Rising Sun|Clock Tower',
 '0a h8 048c 67bef','0368ae s4c 0268ace 37bdef','02468ace 4a 367bcf',
 '0--- --2- 4--- --7- / 9--- ---- 7--. 4---','4--. .5-4 2--- ---1','0--- 0--. 0--- 4--.','0.40 0.40 7.40 0.41',
 '0--- ---- --1- ---2','0--- ---- .1-- --0-','0240 2472 0470 2472','0-24 7.42 0-47 9.74',
 '0--- ---- ---- 1---')
// prettier-ignore
suite('Day Trip','Pop','dance pop upbeat radio hooks',118,'C major','15641546','triad',-6,
 [1,0,1,2,0,0,0,3,5,14,6,8],
 'Here We Go|Radio Kit|Bright Bounce|Summer Chords|Open Road|Kaleidoscope|Call Back|Dance Break|Car Stereo|Sky Blue|Bright Side|Jingles',
 '068ac p4c 02468ace 39bf','048bc s4c 02689ace 37af','024689acde 34bc 6ef',
 '2-24 --74 5-4. 2--0 / 7.74 .5-4 --21 0---','7--- ..42 1-24 .2--','0--. 7.0- .4-0 ..2n','0.4. 7--0 .7.4 2.07',
 '0--. .1-- ..0- .1-.','0-1. 0.11 .1-1 0.1.','0.42 7.94 2.07 4.27','0.2. 4.79 2.74 .24.',
 '0--- --1- 2--- --1-')

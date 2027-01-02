// One of Forma's own songs as separate tracks, for visitors who have no stems
// to hand. Recorded by `npm run demo-stems`.
export const exampleSong = 'Front Porch'
export const stemNames = ['Fingerstyle', 'Grand piano', 'Steel strings', 'Upright bass', 'Rhythm', 'Piano answer']
export const exampleStems = () =>
  Promise.all(
    stemNames.map(async (stem) => {
      const name = exampleSong + ' - ' + stem + '.mp3'
      const response = await fetch('/demo/' + encodeURIComponent(name))
      if (!response.ok) throw Error('The example couldn’t be loaded. Check your connection, then try again.')
      return new File([await response.blob()], name, { type: 'audio/mpeg' })
    }),
  )

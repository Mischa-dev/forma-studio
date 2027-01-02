export async function startMic(audioBitsPerSecond = 192000, device = '') {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('Microphone recording requires HTTPS or localhost and a supported browser.')
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(device ? { deviceId: device } : {}) },
  })
  const release = () => stream.getTracks().forEach((track) => track.stop())
  try {
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond })
    const chunks: Blob[] = []
    let canceled = false
    const result = new Promise<Blob | Error>((resolve) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size && !canceled) chunks.push(event.data)
      }
      recorder.onerror = () => {
        release()
        resolve(new Error('Recording failed. Check the microphone connection.'))
      }
      recorder.onstop = () => {
        release()
        const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type })
        resolve(blob.size ? blob : new Error('No audio captured. Try another take.'))
      }
    })
    let started = false
    const close = () => {
      if (recorder.state !== 'inactive') recorder.stop()
      release()
    }
    return {
      stream,
      start() {
        if (!canceled && !started) {
          recorder.start(1000)
          started = true
        }
      },
      async stop(): Promise<Blob> {
        if (!started) {
          release()
          throw new Error('Recording stopped during count-in.')
        }
        close()
        const data = await result
        if (data instanceof Error) throw data
        return data
      },
      cancel() {
        canceled = true
        chunks.length = 0
        close()
      },
    }
  } catch (error) {
    release()
    throw error
  }
}

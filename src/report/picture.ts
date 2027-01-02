import { openable } from '../convertMedia'

const longest = 1920
export const screenCapture = () => !!navigator.mediaDevices?.getDisplayMedia

function encode(image: CanvasImageSource, width: number, height: number) {
  const scale = Math.min(1, longest / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(Error('The picture could not be saved.'))), 'image/jpeg', 0.86),
  )
}

/** One frame of the tab or window the reporter picks. Undefined if they cancel. */
export async function capturePicture() {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
      preferCurrentTab: true,
    } as DisplayMediaStreamOptions)
  } catch (e) {
    if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')) return
    throw Error('This browser could not take a picture of the screen.')
  }
  try {
    const video = document.createElement('video')
    video.muted = true
    video.srcObject = stream
    await video.play()
    // The first frames can still show the browser's own sharing prompt.
    await new Promise((resolve) => setTimeout(resolve, 350))
    return await encode(video, video.videoWidth, video.videoHeight)
  } finally {
    stream.getTracks().forEach((track) => track.stop())
  }
}

export async function pictureFromFile(file: File) {
  const image = await createImageBitmap(await openable(file))
  try {
    return await encode(image, image.width, image.height)
  } finally {
    image.close()
  }
}

async function draw(file: File, size: (w: number, h: number) => { crop: [number, number, number, number]; to: [number, number] }, quality: number) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const { crop, to } = size(img.naturalWidth, img.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = to[0]
    canvas.height = to[1]
    canvas.getContext('2d')!.drawImage(img, ...crop, 0, 0, ...to)
    return canvas.toDataURL('image/jpeg', quality)
  } catch {
    throw new Error('Bilden gick inte att läsa. Välj en annan.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Beskär till en kvadrat och krymper, så att bilden går snabbt att skicka på mobilnät. */
export const selfie = (file: File) =>
  draw(file, (w, h) => {
    const side = Math.min(w, h)
    return { crop: [(w - side) / 2, (h - side) / 2, side, side], to: [640, 640] }
  }, 0.82)

/** Krymper till högst 1200 px utan att beskära. */
export const photo = (file: File) =>
  draw(file, (w, h) => {
    const k = Math.min(1, 1200 / Math.max(w, h))
    return { crop: [0, 0, w, h], to: [Math.round(w * k), Math.round(h * k)] }
  }, 0.85)

import { Image, StyleSheet, View } from 'react-native'

// All auth scenes are 941x1672 portraits. `top`/`bottom` mark (as a fraction of
// the image height) where the drawn scene starts (cloud) and ends (hill/feet);
// everything below `bottom` is plain green. Measured from the PNGs.
const ASPECT = 941 / 1672
export const AUTH_ART = {
  welcome: { source: require('../assets/img/auth-welcome.png'), top: 0.205, bottom: 0.545 },
  login: { source: require('../assets/img/auth-login.png'), top: 0.207, bottom: 0.575 },
  signup: { source: require('../assets/img/auth-signup-v2.png'), top: 0.171, bottom: 0.398 },
  verify: { source: require('../assets/img/auth-verify.png'), top: 0.215, bottom: 0.573 },
  recovery: { source: require('../assets/img/auth-recovery.png'), top: 0.220, bottom: 0.572 },
  code: { source: require('../assets/img/auth-code.png'), top: 0.207, bottom: 0.580 },
  password: { source: require('../assets/img/auth-password.png'), top: 0.205, bottom: 0.542 },
}

// "Found IT!" wordmark size and its gap below the top safe-area edge.
// Same on phones and tablets. (Takes the screen width in case they ever differ again.)
export function authLogo(_screenWidth) {
  const size = 48
  const top = 28
  const height = size * 1.75
  // backTop vertically centres the 44pt back button on the wordmark.
  return { size, top, height, backTop: top + Math.round((height - 44) / 2) }
}
const MIN_COLUMN = 420
const MIN_VISIBLE_ART = 0.75 // when zooming in, keep at least this much of the art's width

// Landscape tablets (and wide phones) put the art beside the form instead of
// above it; stacked, the form would be pushed below the fold.
export const isAuthSplit = (width, height) => width >= 760 && width > height
export const AUTH_SPLIT_ART_SHARE = 0.5

// Sizes the hero so the scene sits just above the panel, below the wordmark,
// instead of stretching the art to the window height (which left a band of
// plain green on tablets and pushed the scene under the logo in landscape).
export function authHeroLayout({ art, desiredHeight, screenWidth, insetTop, overlap, fixedWidth }) {
  const logo = authLogo(screenWidth)
  const headerBottom = insetTop + logo.top + logo.height + 8
  const span = art.bottom - art.top
  const sceneBottomFor = height => height - overlap - 6
  const fitWidthFor = height => Math.max(0, sceneBottomFor(height) - headerBottom) / span * ASPECT

  // Widest column whose art, scaled to cover it, still fits between logo and panel.
  const minColumn = Math.min(screenWidth, MIN_COLUMN)
  const columnWidth = fixedWidth
    ? Math.round(fixedWidth)
    : Math.round(Math.min(screenWidth, Math.max(minColumn, fitWidthFor(desiredHeight))))

  // If even the narrowest column can't fit, grow the hero (the page scrolls) on
  // wide screens. On phones keep the form on screen and let the sky tuck under the logo.
  const neededHeight = headerBottom + span * (columnWidth / ASPECT) + overlap + 6
  const height = Math.round(screenWidth < 600 || fixedWidth ? desiredHeight : Math.max(desiredHeight, neededHeight))
  const sceneBottom = sceneBottomFor(height)

  if (fixedWidth) {
    // Beside the form: no zoom, just cover the half and centre the scene
    // between the logo and the bottom edge (plain hill fills below it).
    const imageHeight = Math.max(columnWidth / ASPECT, height)
    const sceneHeight = span * imageHeight
    const target = headerBottom + (sceneBottom - headerBottom - sceneHeight) / 2 - art.top * imageHeight
    const top = Math.min(0, Math.max(height - imageHeight, target))
    return { columnWidth, height, logo, image: { width: Math.round(imageHeight * ASPECT), height: Math.round(imageHeight), top: Math.round(top), left: Math.round((columnWidth - imageHeight * ASPECT) / 2) } }
  }

  // Zoom in to use spare height, without cropping too much of the sides.
  let imageWidth = Math.max(columnWidth, Math.min(columnWidth / MIN_VISIBLE_ART, fitWidthFor(height)))
  let imageHeight = imageWidth / ASPECT
  // Never let the top edge of the art show inside the hero.
  if (sceneBottom - art.bottom * imageHeight > 0) {
    imageHeight = sceneBottom / art.bottom
    imageWidth = imageHeight * ASPECT
  }

  return {
    columnWidth,
    height,
    logo,
    image: {
      width: Math.round(imageWidth),
      height: Math.round(imageHeight),
      top: Math.round(sceneBottom - art.bottom * imageHeight),
      left: Math.round((columnWidth - imageWidth) / 2),
    },
  }
}

export function AuthHero({ art, layout, insetTop, style, children }) {
  return <View style={[styles.hero, { height: layout.height, paddingTop: insetTop + layout.logo.top }, style]}>
    <Image source={art.source} resizeMode="cover" accessible={false} style={[styles.image, layout.image]} />
    {children}
  </View>
}

const styles = StyleSheet.create({
  hero: { width: '100%', flexShrink: 0, alignItems: 'center', justifyContent: 'flex-start', overflow: 'hidden', backgroundColor: '#205a23' },
  image: { position: 'absolute' },
})

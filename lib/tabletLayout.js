import { useWindowDimensions } from 'react-native'

// Shared tablet sizing for list and detail screens. Phones (< 600pt wide) get
// `tablet: false` and no extra styles, so their layout stays exactly as before.
export const TABLET_MIN_WIDTH = 600

// `portraitMaxWidth`: a narrower page when the tablet isn't in landscape.
export function useTabletLayout({ maxWidth = 1180, portraitMaxWidth, maxColumns = 3 } = {}) {
  const { width, height } = useWindowDimensions()
  const tablet = width >= TABLET_MIN_WIDTH
  // Landscape tablets: wide enough for side-by-side sections.
  const wide = tablet && width >= 1000 && width > height
  const columns = !tablet ? 1 : Math.min(maxColumns, width >= 1100 ? 3 : 2)
  const gap = 14
  const sidePadding = tablet ? 24 : 16
  const pageMax = !wide && portraitMaxWidth ? portraitMaxWidth : maxWidth
  const contentWidth = Math.min(width, tablet ? pageMax : 620) - sidePadding * 2
  const cellWidth = Math.floor((contentWidth - gap * (columns - 1)) / columns)
  // Spread onto `ui.content` (which caps phones at 620pt).
  const contentStyle = tablet ? { maxWidth: contentWidth + sidePadding * 2, paddingHorizontal: sidePadding } : null
  // For fixed headers and footers outside the scroll view, so they line up with the content.
  const barStyle = tablet ? { width: '100%', maxWidth: contentWidth, alignSelf: 'center' } : null
  return { width, height, tablet, wide, columns, gap, sidePadding, contentWidth, cellWidth, contentStyle, barStyle }
}

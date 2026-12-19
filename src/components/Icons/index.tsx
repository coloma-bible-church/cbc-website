// The site's icons, as Josh drew them for the design. His exports are in design/figma/icons/, where
// manifest.json says which Figma layer each one is and where the design uses it; these are the same
// drawings without their fixed colors. The sermon play button draws its own (SermonPlayButton). The
// design has no player controls, so the sermon player's (SkipBack15Icon to ThinCloseIcon, below)
// aren't his: they're drawn in the same thin 1px line as his chevrons and arrows.
//
// Each takes its color from the text around it (currentColor). Leave it that way where you can: in
// Windows' high contrast mode an icon with a color class of its own (text-navy) keeps that color,
// navy on black, while one that inherits its color takes the mode's. Screen readers skip them: put
// the words beside the icon, or in an sr-only span inside the link or button.
import React from 'react'

import { cn } from '@/utilities/ui'

export type IconProps = Omit<
  React.SVGProps<SVGSVGElement>,
  'children' | 'height' | 'ref' | 'viewBox' | 'width'
> & {
  /**
   * How tall it is, in pixels; its width follows the drawing's shape. Without it, the size the
   * design draws it. A class that sets both the height and the width (h-4 w-3, lg:h-20 lg:w-16)
   * wins over it, for a size that changes with the screen.
   */
  size?: number
}

const round = (value: number) => Math.round(value * 100) / 100

/** An icon's <svg>, for a drawing `width` x `height` (its viewBox) */
const Svg: React.FC<IconProps & { children: React.ReactNode; height: number; width: number }> = ({
  children,
  className,
  height,
  size = height,
  width,
  ...props
}) => (
  <svg
    aria-hidden="true"
    className={cn('shrink-0', className)}
    // Sized here, so a Button doesn't give it its own icon size (ui/button.tsx)
    data-slot="icon"
    fill="none"
    focusable="false"
    height={size}
    viewBox={`0 0 ${width} ${height}`}
    width={round((size * width) / height)}
    {...props}
  >
    {children}
  </svg>
)

/** The phone menu's button: three bars, 33 x 23, 3px thick (hamburger.svg) */
export const MenuIcon: React.FC<IconProps> = (props) => (
  <Svg height={23} width={33} {...props}>
    <path d="M0 1.5h33M0 11.5h33M0 21.5h33" stroke="currentColor" strokeWidth={3} />
  </Svg>
)

/**
 * Closing the phone menu: a cross in the menu icon's 3px weight, 26 x 26. The design has no close
 * button, so this one isn't Josh's.
 */
export const CloseIcon: React.FC<IconProps> = (props) => (
  <Svg height={26} width={26} {...props}>
    <path d="M2 2l22 22M24 2L2 24" stroke="currentColor" strokeWidth={3} />
  </Svg>
)

/** The magnifier at the start of a search box, 15 x 15 (search.svg) */
export const SearchIcon: React.FC<IconProps> = (props) => (
  <Svg height={15} width={15} {...props}>
    <path
      d="M14.9 13.8L10.4 9.3C11.2 8.3 11.6 7.1 11.6 5.8C11.6 2.6 9 0 5.8 0C2.6 0 0 2.6 0 5.8C0 9 2.6 11.6 5.8 11.6C7.1 11.6 8.3 11.1 9.3 10.4L13.8 14.9C13.9 15.1 14.2 15 14.4 14.9L14.8 14.4C15 14.2 15.1 13.9 14.9 13.8ZM1.5 5.8C1.5 3.4 3.4 1.5 5.8 1.5C8.2 1.5 10.1 3.4 10.1 5.8C10.1 8.2 8.2 10.1 5.8 10.1C3.4 10.1 1.5 8.2 1.5 5.8Z"
      fill="currentColor"
    />
  </Svg>
)

/**
 * The thin arrow up and to the right after a link to another site, 14 x 14 (link-arrow.svg; the
 * design's first hymn has a slightly different drawing of it, link-arrow-first.svg)
 */
export const LinkArrowIcon: React.FC<IconProps> = (props) => (
  <Svg height={14} width={14} {...props}>
    <path
      d="M0.4 13.5L0.8 13.9L13.8 0.9L13.4 0.5L13 0.1L0 13.1L0.4 13.5ZM13.9 0.5C13.9 0.2 13.7 0 13.4 0L8.9 0C8.6 0 8.4 0.2 8.4 0.5C8.4 0.8 8.6 1 8.9 1L12.9 1L12.9 5C12.9 5.3 13.1 5.5 13.4 5.5C13.7 5.5 13.9 5.3 13.9 5L13.9 0.5Z"
      fill="currentColor"
    />
  </Svg>
)

/** The arrow down before "Download Audio", 8 x 13 (download-arrow.svg) */
export const DownloadArrowIcon: React.FC<IconProps> = (props) => (
  <Svg height={13} width={8} {...props}>
    <path d="M3.6 11.6L1.1 7.1H6.1Z" fill="currentColor" />
    <path d="M3.6 1.1V11.6M3.6 11.6L6.1 7.1H1.1Z" stroke="currentColor" />
  </Svg>
)

/**
 * The thin chevron of the sermon search's dropdowns, 10 x 7 (chevron-down.svg). The design draws
 * each dropdown's a little differently (the other chevron-down-*.svg); the site uses this one for
 * them all.
 */
export const ChevronDownIcon: React.FC<IconProps> = (props) => (
  <Svg height={7} width={10} {...props}>
    <path d="M1 1L5 6L9 1" stroke="currentColor" />
  </Svg>
)

/** The same chevron pointing left, 7 x 10, as in "‹ Previous" */
export const ChevronLeftIcon: React.FC<IconProps> = (props) => (
  <Svg height={10} width={7} {...props}>
    <path d="M6 1L1 5L6 9" stroke="currentColor" />
  </Svg>
)

/** The same chevron pointing right, 7 x 10, as in "Next ›" */
export const ChevronRightIcon: React.FC<IconProps> = (props) => (
  <Svg height={10} width={7} {...props}>
    <path d="M1 1L6 5L1 9" stroke="currentColor" />
  </Svg>
)

/**
 * The plus on a closed "We Believe" bar: two 3px bars crossing in the middle, 27 x 27. Josh's
 * (plus.svg) is 28 x 28 with its bars' middles on whole pixels (x 14, y 13), so each 3px bar
 * half-covered a pixel on both sides, which blurs it, and its arms reached 13 to 14.5 from the
 * middle. This one keeps his weight and length with each bar's middle at 13.5: a bar fills three
 * whole pixels (six at 2x), and every arm reaches 13.5.
 */
export const PlusIcon: React.FC<IconProps> = (props) => (
  <Svg height={27} width={27} {...props}>
    <path d="M13.5 0V27M27 13.5H0" stroke="currentColor" strokeWidth={3} />
  </Svg>
)

/** The plus without its upright, for an open bar: the same 27 x 27 box, so nothing moves */
export const MinusIcon: React.FC<IconProps> = (props) => (
  <Svg height={27} width={27} {...props}>
    <path d="M27 13.5H0" stroke="currentColor" strokeWidth={3} />
  </Svg>
)

/**
 * A bulletin: a white page with a gray folded corner and a download arrow, 52 x 65
 * (bulletin-download.svg; the phone frame draws it at 43 x 54). The arrow is navy unless a text
 * color is given; the page stays white on any band, and in high contrast mode, as it's a sheet of
 * paper.
 */
export const BulletinIcon: React.FC<IconProps> = ({ className, ...props }) => (
  <Svg className={cn('text-navy', className)} height={65} width={52} {...props}>
    <path className="fill-white" d="M52 14.1V65H0V0H37.9V14.1H52Z" />
    <path className="fill-[#c1c1c1]" d="M52 14.1H37.9V0L52 14.1Z" />
    <path
      d="M25.5 42.1H25.5C25.6 42.2 25.6 42.2 25.7 42.3C25.7 42.3 25.7 42.3 25.7 42.3C25.8 42.3 25.9 42.3 26 42.3C26.1 42.3 26.2 42.3 26.3 42.3C26.3 42.3 26.3 42.3 26.3 42.3C26.3 42.2 26.4 42.2 26.5 42.1H26.5L31.3 37.1C31.4 37 31.5 36.8 31.4 36.6C31.4 36.5 31.4 36.3 31.2 36.2C31.1 36.1 31 36 30.8 36C30.6 36 30.4 36.1 30.3 36.2L26.6 40.1V20.6C26.6 20.4 26.6 20.2 26.5 20.1C26.3 20 26.2 19.9 26 19.9C25.8 19.9 25.7 20 25.5 20.1C25.4 20.2 25.3 20.4 25.3 20.6V40.1L21.7 36.2C21.5 36.1 21.4 36 21.2 36C21 36 20.9 36.1 20.7 36.2C20.6 36.3 20.6 36.5 20.5 36.6C20.5 36.8 20.6 37 20.7 37.1L25.5 42.1Z"
      fill="currentColor"
    />
    <path
      d="M41.7 41C41.5 41 41.4 41.1 41.3 41.2C41.1 41.3 41.1 41.5 41.1 41.7V47.6H10.9V41.7C10.9 41.5 10.9 41.3 10.7 41.2C10.6 41.1 10.4 41 10.3 41C10.1 41 9.9 41.1 9.8 41.2C9.7 41.3 9.6 41.5 9.6 41.7V48.3C9.6 48.4 9.7 48.6 9.8 48.7C9.9 48.8 10.1 48.9 10.3 48.9H41.7C41.9 48.9 42.1 48.8 42.2 48.7C42.3 48.6 42.4 48.4 42.4 48.3V41.7C42.4 41.5 42.3 41.3 42.2 41.2C42.1 41.1 41.9 41 41.7 41Z"
      fill="currentColor"
    />
  </Svg>
)

// The sermon player's: a 24 x 24 circle of radius 9 round (12, 13), open at the top on the side the
// arrow turns towards, with the seconds it skips inside it

/** Back 15 seconds: the arrow turning back, to the left, round "15", 24 x 24 */
export const SkipBack15Icon: React.FC<IconProps> = (props) => (
  <Svg height={24} width={24} {...props}>
    <path d="M12 4A9 9 0 1 1 4.21 8.5M14.5 1.5L12 4L14.5 6.5" stroke="currentColor" />
    <path
      d="M8.6 10.6L10.1 9.5V16.5M15.6 9.5H12.3L11.9 12.6C12.3 12.2 12.9 12 13.5 12C14.8 12 15.7 12.9 15.7 14.25C15.7 15.6 14.8 16.5 13.5 16.5C12.7 16.5 12.1 16.2 11.7 15.6"
      stroke="currentColor"
    />
  </Svg>
)

/** Forward 30 seconds: the same drawing turned the other way, round "30", 24 x 24 */
export const SkipForward30Icon: React.FC<IconProps> = (props) => (
  <Svg height={24} width={24} {...props}>
    <path d="M12 4A9 9 0 1 0 19.79 8.5M9.5 1.5L12 4L9.5 6.5" stroke="currentColor" />
    <path
      d="M8 10.2C8.4 9.7 9 9.5 9.6 9.5C10.7 9.5 11.4 10.2 11.4 11.1C11.4 12 10.7 12.7 9.6 12.7H9.1M9.6 12.7C10.8 12.7 11.6 13.5 11.6 14.6C11.6 15.7 10.8 16.5 9.6 16.5C8.9 16.5 8.2 16.2 7.8 15.6M14.4 9.5C13.3 9.5 12.6 10.9 12.6 13C12.6 15.1 13.3 16.5 14.4 16.5C15.5 16.5 16.2 15.1 16.2 13C16.2 10.9 15.5 9.5 14.4 9.5Z"
      stroke="currentColor"
    />
  </Svg>
)

/**
 * Start over: a line, and a play triangle pointing back to it, shaped as Josh's are, 24 x 24 (the
 * drawing 11 tall, in the middle)
 */
export const StartOverIcon: React.FC<IconProps> = (props) => (
  <Svg height={24} width={24} {...props}>
    <path d="M6.5 6.5V17.5" stroke="currentColor" />
    <path d="M17.5 6.5V17.5L8.5 12Z" fill="currentColor" />
  </Svg>
)

/** Closing the sermon player: a cross in the thin 1px line, 16 x 16 */
export const ThinCloseIcon: React.FC<IconProps> = (props) => (
  <Svg height={16} width={16} {...props}>
    <path d="M1.5 1.5L14.5 14.5M14.5 1.5L1.5 14.5" stroke="currentColor" />
  </Svg>
)

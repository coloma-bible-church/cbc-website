import { DefaultNodeTypes, type DefaultTypedEditorState } from '@payloadcms/richtext-lexical'
import {
  type JSXConverter,
  JSXConvertersFunction,
  LinkJSXConverter,
  RichText as ConvertRichText,
} from '@payloadcms/richtext-lexical/react'
import { cloneElement, isValidElement, type ReactNode } from 'react'

import { NewTabNote } from '@/components/NewTabLink'
import { cn } from '@/utilities/ui'

// Links are addresses (src/fields/defaultLexical.ts): none can name a page or a post any more
const internalDocToHref = () => '#'
const links = LinkJSXConverter({ internalDocToHref })

type LinkNode = Extract<DefaultNodeTypes, { type: 'link' | 'autolink' }>

/**
 * A link in the text as Payload draws it: its address (none for an autolink without one, '#' for
 * an old link to a document) and, for one an editor set to open in a new tab, the same rel and
 * target as NEW_TAB. That one also ends with the site's NewTabNote, so it says so to screen
 * readers as every other new-tab link does.
 */
function withNewTabNote<T extends LinkNode>(convert: JSXConverter<T>): JSXConverter<T> {
  return function LinkInText(args) {
    const link = typeof convert === 'function' ? convert(args) : convert
    if (!args.node.fields.newTab || !isValidElement<{ children?: ReactNode }>(link)) return link
    return cloneElement(link, undefined, link.props.children, <NewTabNote />)
  }
}

// No editor can insert blocks: only the default converters, and links
const jsxConverters: JSXConvertersFunction<DefaultNodeTypes> = ({ defaultConverters }) => ({
  ...defaultConverters,
  autolink: withNewTabNote(links.autolink),
  link: withNewTabNote(links.link),
})

type Props = {
  data: DefaultTypedEditorState
} & React.HTMLAttributes<HTMLDivElement>

// The typography plugin's grays give way to the text's own color. List markers aren't here: the
// Text section colors its own, and a sermon outline's stay gray.
const TEXT_COLORS =
  '[--tw-prose-body:currentColor] [--tw-prose-headings:currentColor] [--tw-prose-bold:currentColor] [--tw-prose-links:currentColor]'

export default function RichText(props: Props) {
  const { className, ...rest } = props
  return (
    <ConvertRichText
      converters={jsxConverters}
      className={cn('rich-text max-w-none mx-auto prose md:prose-md', TEXT_COLORS, className)}
      {...rest}
    />
  )
}

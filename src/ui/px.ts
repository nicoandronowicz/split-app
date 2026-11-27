import { options } from 'preact'

// Preact 11 no longer turns `style={{ padding: 14 }}` into "14px": the number is dropped and the
// element silently loses its padding, gap, height... Add the unit back for every non-unitless property.
const UNITLESS = /^(?:flex|flexGrow|flexShrink|opacity|zIndex|fontWeight|lineHeight|order|zoom|scale|aspectRatio|columnCount|gridRow|gridColumn|gridRowStart|gridRowEnd|gridColumnStart|gridColumnEnd|tabSize|orphans|widows|fillOpacity|strokeOpacity|strokeWidth|animationIterationCount|--.*)$/

export function px(style: Record<string, unknown>) {
  let out: Record<string, unknown> | null = null
  for (const k in style) {
    const v = style[k]
    if (typeof v === 'number' && v !== 0 && !UNITLESS.test(k)) (out ??= { ...style })[k] = v + 'px'
  }
  return out ?? style
}

const prev = options.vnode
options.vnode = vnode => {
  const p = vnode.props as { style?: unknown }
  if (typeof vnode.type === 'string' && p.style && typeof p.style === 'object') p.style = px(p.style as Record<string, unknown>)
  prev?.(vnode)
}

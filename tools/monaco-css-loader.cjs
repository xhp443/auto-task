const fs = require('node:fs')
const path = require('node:path')

const MIME_TYPES = {
  eot: 'application/vnd.ms-fontobject',
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  otf: 'font/otf',
  png: 'image/png',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  webp: 'image/webp',
  woff: 'font/woff',
  woff2: 'font/woff2'
}

/**
 * monaco 系列包的样式加载器。
 *
 * 这些包用 `import * as styles from './x.css'` 再交给 `registerCss` 注入，
 * 需要 CSS 以字符串形式导出（`type: 'text'` 能满足，但拿不到改写 url() 的机会）。
 *
 * 样式注入后 `url()` 按文档地址解析，相对路径指向站点根目录必然 404，
 * 所以这里直接把引用的字体、图片内联成 data URL。
 */
module.exports = function monacoCssLoader(source) {
  const directory = path.dirname(this.resourcePath)
  const text = typeof source === 'string' ? source : source.toString('utf8')

  const css = text.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, _quote, request) => {
    // 已经是绝对地址或内联数据，不需要处理
    if (/^(?:data:|https?:|video:|#)/.test(request) || request.startsWith('/')) {
      return match
    }

    const file = path.resolve(directory, request.split(/[?#]/)[0])
    const extension = path.extname(file).slice(1).toLowerCase()
    const mime = MIME_TYPES[extension]

    if (!mime) {
      throw new Error(`monaco 样式引用了无法内联的资源: ${request}（${this.resourcePath}）`)
    }

    const data = fs.readFileSync(file).toString('base64')

    return `url("data:${mime};base64,${data}")`
  })

  return `export default ${JSON.stringify(css)}`
}

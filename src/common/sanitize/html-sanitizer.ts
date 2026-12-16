import sanitizeHtml from 'sanitize-html';

export interface SanitizeEmailHtmlOptions {
  blockRemoteImages?: boolean;
}

const ALLOWED_TAGS = [
  'a',
  'abbr',
  'b',
  'blockquote',
  'br',
  'caption',
  'code',
  'col',
  'colgroup',
  'dd',
  'del',
  'div',
  'dl',
  'dt',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'img',
  'ins',
  'li',
  'mark',
  'ol',
  'p',
  'pre',
  'q',
  's',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
];

const ALLOWED_ATTRIBUTES: Record<string, string[]> = {
  a: ['href', 'name', 'target', 'rel', 'title'],
  img: ['src', 'alt', 'title', 'width', 'height'],
  td: ['colspan', 'rowspan', 'align', 'valign'],
  th: ['colspan', 'rowspan', 'align', 'valign'],
  table: ['border', 'cellpadding', 'cellspacing', 'width'],
  '*': ['class', 'dir', 'lang'],
};

function isRemoteImageSrc(src: string): boolean {
  const normalized = src.trim().toLowerCase();
  return normalized.startsWith('http://') || normalized.startsWith('https://') || normalized.startsWith('//');
}

/**
 * Sanitizes untrusted email HTML by stripping scripts, event handlers,
 * iframes, forms, and dangerous URI schemes such as javascript:.
 * Optionally blocks remote images when blockRemoteImages is true.
 */
export function sanitizeEmailHtml(
  html: string,
  options: SanitizeEmailHtmlOptions = {},
): string {
  if (!html) {
    return '';
  }

  const blockRemoteImages = options.blockRemoteImages ?? false;

  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRIBUTES,
    allowedSchemes: ['http', 'https', 'mailto', 'cid'],
    allowedSchemesByTag: {
      img: ['http', 'https', 'cid'],
      a: ['http', 'https', 'mailto'],
    },
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: {
          ...attribs,
          rel: 'noopener noreferrer',
        },
      }),
    },
    exclusiveFilter: (frame) => {
      if (blockRemoteImages && frame.tag === 'img') {
        const src = frame.attribs.src ?? '';
        return isRemoteImageSrc(src);
      }
      return false;
    },
  });
}

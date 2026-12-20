import { type FC } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import { cn } from '@/utils'
import { ScrollArea, ScrollBar } from '@/components/ui/ScrollArea'

export interface MarkdownProps {
  children?: string
  className?: string
}

const safeProtocol = /^(https?|ircs?|mailto|xmpp)$/i

/**
 * https://github.com/remarkjs/react-markdown/blob/baad6c53764e34c4ead41e2eaba176acfc87538a/lib/index.js#L293
 */
const urlTransform = (value: string) => {
  const colon = value.indexOf(':')
  const questionMark = value.indexOf('?')
  const numberSign = value.indexOf('#')
  const slash = value.indexOf('/')

  if (
    colon < 0 ||
    (slash > -1 && colon > slash) ||
    (questionMark > -1 && colon > questionMark) ||
    (numberSign > -1 && colon > numberSign) ||
    safeProtocol.test(value.slice(0, colon))
  ) {
    return value
  }

  return ''
}

const Markdown: FC<MarkdownProps> = ({ children = '', className }) => {
  return (
    <div className={cn('prose prose-base prose-slate break-words text-foreground dark:text-foreground', className)}>
      <ReactMarkdown
        urlTransform={urlTransform}
        components={{
          h1: ({ className, ...props }) => (
            <h1 className={cn('my-2 mt-0 font-semibold text-2xl dark:text-foreground', className)} {...props} />
          ),
          h2: ({ className, ...props }) => (
            <h2 className={cn('mb-2 mt-0 font-semibold dark:text-foreground', className)} {...props} />
          ),
          h3: ({ className, ...props }) => (
            <h3 className={cn('mb-2 mt-0 font-semibold dark:text-foreground', className)} {...props} />
          ),
          h4: ({ className, ...props }) => (
            <h4 className={cn('mb-2 mt-0 font-semibold dark:text-foreground', className)} {...props} />
          ),
          img: ({ className, alt, ...props }) => (
            <img
              className={cn('my-2 max-w-[100%] rounded', className)}
              alt={alt || ''}
              referrerPolicy="no-referrer"
              loading="lazy"
              {...props}
            />
          ),
          strong: ({ className, ...props }) => <strong className={cn('dark:text-foreground', className)} {...props} />,
          a: ({ className, ...props }) => (
            <a
              className={cn('text-primary font-semibold underline underline-offset-2 hover:opacity-80', className)}
              {...props}
              target="_blank"
              rel="noopener noreferrer"
            />
          ),
          ul: ({ className, ...props }) => {
            Reflect.deleteProperty(props, 'ordered')
            return <ul className={cn('text-sm [&:not([depth="0"])]:my-0 ', className)} {...props} />
          },
          input: ({ className, ...props }) => <input className={cn('my-0', className)} {...props} />,
          table: ({ className, ...props }) => (
            <div className="my-2 w-full">
              <ScrollArea scrollLock={false}>
                <table className={cn('my-0 w-full rounded-md', className)} {...props} />
                <ScrollBar orientation="horizontal" />
              </ScrollArea>
            </div>
          ),
          tr: ({ className, ...props }) => (
            <tr className={cn('m-0 border-t p-0 even:bg-muted', className)} {...props} />
          ),
          th: ({ className, ...props }) => (
            <th
              className={cn(
                'border px-3 py-2 text-left font-bold [&[align=center]]:text-center [&[align=right]]:text-right',
                className
              )}
              {...props}
            />
          ),
          td: ({ className, ...props }) => (
            <td
              className={cn(
                'border px-3 py-2 text-left [&[align=center]]:text-center [&[align=right]]:text-right',
                className
              )}
              {...props}
            />
          ),
          pre: ({ className, children, ...props }) => (
            <ScrollArea className="my-2 w-full overscroll-y-auto" scrollLock={false}>
              <pre className={cn('my-0 rounded-lg p-3', className)} {...props}>
                {children}
              </pre>
              <ScrollBar orientation="horizontal" />
            </ScrollArea>
          ),
          code: ({ className, ...props }) => (
            <code className={cn('font-mono text-sm', className)} {...props} />
          )
        }}
        remarkPlugins={[remarkGfm, remarkBreaks]}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}

Markdown.displayName = 'Markdown'

export { Markdown }

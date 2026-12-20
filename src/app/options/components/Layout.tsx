import { FC, ReactNode } from 'react'

export interface LayoutProps {
  children?: ReactNode
}

const Layout: FC<LayoutProps> = ({ children }) => {
  return (
    <div className="relative min-h-screen w-full bg-background text-foreground font-sans">
      <div className="fixed inset-x-0 top-0 z-20 h-[3px] bg-saffron" aria-hidden="true" />
      <div className="relative z-10 min-h-screen w-full">{children}</div>
    </div>
  )
}

Layout.displayName = 'Layout'
export default Layout

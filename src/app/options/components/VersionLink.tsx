import { FC } from 'react'
import { Button } from '@/components/ui/Button'
import Link from '@/components/Link'
import { version } from '@/../package.json'

const VersionLink: FC = () => {
  return (
    <Button
      asChild
      size="sm"
      variant="ghost"
      className="fixed right-4 top-3 z-30 rounded-full px-3 text-xs font-semibold text-primary"
    >
      <Link underline={false} href="https://github.com/tbdavid2019/chrome-webtalk">
        v{version}
      </Link>
    </Button>
  )
}

VersionLink.displayName = 'VersionLink'

export default VersionLink

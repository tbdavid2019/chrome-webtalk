import { Button } from '@/components/ui/Button'
import { createElement } from '@/utils'
import { ImageIcon } from 'lucide-react'

export interface ImageButtonProps {
  onSelect?: (file: File) => void
  onSelectMultiple?: (files: File[]) => void
  disabled?: boolean
  multiple?: boolean
}

const ImageButton = ({ onSelect, onSelectMultiple, disabled, multiple = false }: ImageButtonProps) => {
  const handleClick = () => {
    const input = createElement<HTMLInputElement>(
      `<input type="file" accept="image/png,image/jpeg,image/webp" ${multiple ? 'multiple' : ''} />`
    )

    input.addEventListener(
      'change',
      async (e: Event) => {
        const files = Array.from((e.target as HTMLInputElement).files ?? [])
        if (multiple) {
          onSelectMultiple?.(files)
        } else if (files[0]) {
          onSelect?.(files[0])
        }
      },
      { once: true }
    )

    input.click()
  }

  return (
    <Button
      type="button"
      disabled={disabled}
      onClick={handleClick}
      variant="ghost"
      size="icon"
      className="size-8 shrink-0 rounded-lg text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors"
      title="上傳圖片"
      aria-label="上傳圖片"
    >
      <ImageIcon size={18} strokeWidth={1.8} />
    </Button>
  )
}

ImageButton.displayName = 'ImageButton'

export default ImageButton

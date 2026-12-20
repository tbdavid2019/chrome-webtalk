import React from 'react'
import { type ChangeEvent } from 'react'
import { ImagePlusIcon } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/Avatar'
import { Label } from '@/components/ui/Label'
import { blobToBase64, cn, compressImage } from '@/utils'

export interface AvatarSelectProps {
  value?: string
  className?: string
  disabled?: boolean
  compressSize?: number
  onSuccess?: (blob: string) => void
  onWarning?: (error: Error) => void
  onError?: (error: Error) => void
  onChange?: (src: string) => void
}

const AvatarSelect = React.forwardRef<HTMLInputElement, AvatarSelectProps>(
  ({ onChange, value, onError, onWarning, onSuccess, className, compressSize = 8 * 1024, disabled }, ref) => {
    const handleChange = async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (file) {
        if (!/image\/(png|jpeg|webp)/.test(file.type)) {
          onWarning?.(new Error('Only PNG, JPEG and WebP image are supported. / 僅支援 PNG、JPEG、WebP 圖檔'))
          return
        }

        try {
          /** Keep avatar payloads small for local storage and peer synchronization. */
          const blob = await compressImage({ input: file, targetSize: compressSize, outputType: 'image/webp' })
          const base64 = await blobToBase64(blob)
          onSuccess?.(base64)
          onChange?.(base64)
        } catch (error) {
          onError?.(error as Error)
        }
      }
    }
    return (
      <Label className="contents">
        <Avatar
          tabIndex={disabled ? -1 : 0}
          role="button"
          aria-label="選擇頭像圖片"
          onKeyDown={(event) => {
            if (disabled) return
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              event.currentTarget.nextElementSibling?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
            }
          }}
          className={cn(
            'group h-24 w-24 cursor-pointer border-4 border-card shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
            {
              'cursor-not-allowed': disabled,
              'opacity-50': disabled
            },
            className
          )}
        >
          <AvatarImage src={value} className="size-full" alt="avatar" />
          <AvatarFallback>
            <ImagePlusIcon size={30} className="text-slate-400 group-hover:text-slate-500" />
          </AvatarFallback>
        </Avatar>
        <input
          ref={ref}
          hidden
          disabled={disabled}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleChange}
        />
      </Label>
    )
  }
)
AvatarSelect.displayName = 'AvatarSelect'

export default AvatarSelect

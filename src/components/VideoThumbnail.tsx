import { useState } from 'react';
import { Music2 } from 'lucide-react';

interface VideoThumbnailProps {
  src?: string;
  alt: string;
  className?: string;
}

export function VideoThumbnail({ src, alt, className = '' }: VideoThumbnailProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#1C1F26] to-[#111318] text-zinc-400 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Music2 className="h-7 w-7 text-amber-500/80" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
      loading="lazy"
    />
  );
}

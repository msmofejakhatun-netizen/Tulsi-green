'use client';

import React, { useEffect, useState } from 'react';
import { resolveEmployeeDocSignedUrl } from '@/lib/hr-letters';

interface EmployeeAvatarProps {
  photoUrlOrPath: string | null | undefined;
  fullName: string;
  className?: string;
  fallbackClassName?: string;
  fallbackText?: string;
}

export default function EmployeeAvatar({
  photoUrlOrPath,
  fullName,
  className = 'w-9 h-9 rounded-full object-cover border border-white/[0.12] shrink-0',
  fallbackClassName = 'w-9 h-9 rounded-full bg-[#0F3322] border border-[#4D7C3E]/40 text-[#6EE7B7] font-bold text-xs flex items-center justify-center shrink-0',
  fallbackText,
}: EmployeeAvatarProps) {
  const [resolved, setResolved] = useState<{ source: string; url: string | null } | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!photoUrlOrPath) return;
    let active = true;

    void resolveEmployeeDocSignedUrl(photoUrlOrPath, 3600).then((url) => {
      if (active) {
        setResolved({ source: photoUrlOrPath, url });
      }
    });

    return () => {
      active = false;
    };
  }, [photoUrlOrPath]);

  const resolvedUrl =
    photoUrlOrPath && resolved?.source === photoUrlOrPath ? resolved.url : null;
  const loadFailed = Boolean(resolvedUrl && failedUrl === resolvedUrl);
  const initials = fallbackText ?? fullName.slice(0, 2).toUpperCase();

  if (resolvedUrl && !loadFailed) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={resolvedUrl}
        alt={fullName}
        className={className}
        onError={() => setFailedUrl(resolvedUrl)}
      />
    );
  }

  return <div className={fallbackClassName}>{initials}</div>;
}

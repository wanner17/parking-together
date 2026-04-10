'use client';

import { useState } from 'react';

export default function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback: execCommand
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <button
      onClick={handleCopy}
      className="text-xs px-2 py-0.5 rounded-lg border transition-colors flex-shrink-0"
      style={{
        borderColor: copied ? '#16A34A' : '#E5E7EB',
        color: copied ? '#16A34A' : '#9CA3AF',
        background: copied ? '#F0FDF4' : 'white',
      }}
    >
      {copied ? '복사됨' : '복사'}
    </button>
  );
}

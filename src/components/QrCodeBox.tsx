import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeBoxProps {
  value: string;
  size?: number;
  label?: string;
}

export const QrCodeBox: React.FC<QrCodeBoxProps> = ({ value, size = 156, label }) => {
  const [svgMarkup, setSvgMarkup] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    if (!value) {
      setSvgMarkup('');
      return;
    }
    QRCode.toString(value, {
      type: 'svg',
      width: size,
      margin: 1,
      color: {
        dark: '#FAF5F8',
        light: '#161119',
      },
    })
      .then((svg) => {
        if (!cancelled) setSvgMarkup(svg);
      })
      .catch(() => {
        if (!cancelled) setSvgMarkup('');
      });
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (!value) return null;

  return (
    <div className="inline-flex flex-col items-center gap-1.5 rounded-xl border border-[#F5EFF3]/12 bg-[#161119] p-2.5">
      {svgMarkup ? (
        <div
          style={{ width: size, height: size }}
          className="overflow-hidden rounded-lg [&>svg]:h-full [&>svg]:w-full"
          aria-label={label || 'QR-Code'}
          dangerouslySetInnerHTML={{ __html: svgMarkup }}
        />
      ) : (
        <div
          style={{ width: size, height: size }}
          className="flex items-center justify-center rounded-lg bg-[#1D1620] text-[11px] text-[#A896A3]"
        >
          QR lädt …
        </div>
      )}
      {label && <span className="text-[10px] text-[#A896A3] text-center">{label}</span>}
    </div>
  );
};

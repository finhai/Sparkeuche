import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeBoxProps {
  value: string;
  size?: number;
  label?: string;
}

export const QrCodeBox: React.FC<QrCodeBoxProps> = ({ value, size = 156, label }) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    if (!value) {
      setDataUrl('');
      return;
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      color: {
        dark: '#FAF5F8',
        light: '#161119',
      },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (!value) return null;

  return (
    <div className="inline-flex flex-col items-center gap-1.5 rounded-xl border border-[#F5EFF3]/12 bg-[#161119] p-2.5">
      {dataUrl ? (
        <img
          src={dataUrl}
          width={size}
          height={size}
          alt={label || 'QR-Code'}
          className="overflow-hidden rounded-lg block"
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

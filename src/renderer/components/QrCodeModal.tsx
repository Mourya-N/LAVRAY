import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, QrCode, X } from 'lucide-react';
import { generateQrMatrix } from '@shared/qr-code';

interface QrCodeModalProps {
  url: string;
  onClose: () => void;
}

export const QrCodeModal: React.FC<QrCodeModalProps> = ({ url: initialUrl, onClose }) => {
  const [url, setUrl] = useState(initialUrl);
  const [copied, setCopied] = useState(false);

  const qr = useMemo(() => generateQrMatrix(url || 'https://lavray.local'), [url]);

  const svgMarkup = useMemo(() => {
    const pad = 4;
    const total = qr.size + pad * 2;
    const rects: string[] = [];
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          rects.push(`<rect x="${c + pad}" y="${r + pad}" width="1" height="1" fill="#0f172a"/>`);
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/>${rects.join('')}</svg>`;
  }, [qr]);

  const copyLink = async () => {
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const downloadSvg = () => {
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml' });
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = 'lavray-page-qr.svg';
    a.click();
    URL.revokeObjectURL(objectUrl);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="glass-primary w-full max-w-sm rounded-2xl border border-lavray-border p-5 shadow-lavray-lg space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-sm text-lavray-text">
            <QrCode className="h-4 w-4 text-lavray-accent" />
            Create QR Code for this Page
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR Code"
            className="rounded-lg p-1 text-lavray-muted hover:bg-lavray-elevated"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex justify-center rounded-xl bg-white p-4 border border-lavray-border">
          <div
            className="h-48 w-48"
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
        </div>

        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="w-full rounded-lg border border-lavray-border bg-lavray-surface px-3 py-1.5 font-mono text-xs text-lavray-text outline-none focus:border-lavray-accent"
        />

        <div className="flex items-center justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={() => void copyLink()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-lavray-elevated px-3 py-1.5 font-medium text-lavray-text hover:bg-lavray-hover"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-lavray-success" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy URL'}
          </button>
          <button
            type="button"
            onClick={downloadSvg}
            className="inline-flex items-center gap-1.5 rounded-lg bg-lavray-accent px-3 py-1.5 font-medium text-lavray-accent-fg"
          >
            <Download className="h-3.5 w-3.5" />
            Download QR
          </button>
        </div>
      </div>
    </div>
  );
};

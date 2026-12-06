"use client";

import { X, Download } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";

interface LightboxProps {
  src: string;
  alt?: string;
  onClose: () => void;
}

export function Lightbox({ src, alt = "Full size", onClose }: LightboxProps) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    document.body.dataset.lightbox = String((parseInt(document.body.dataset.lightbox || "0", 10) || 0) + 1);
    return () => {
      window.removeEventListener("keydown", handler);
      { const _n = (parseInt(document.body.dataset.lightbox || "0", 10) || 1) - 1; if (_n > 0) document.body.dataset.lightbox = String(_n); else delete document.body.dataset.lightbox; }
    };
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[200] bg-black flex items-center justify-center p-4"
      onClick={onClose}
    >
      <button
        onClick={onClose}
        className="absolute top-4 right-4 p-2 bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors"
      >
        <X className="w-5 h-5" />
      </button>
      <img
        src={src}
        alt={alt}
        className="max-w-full max-h-full object-contain rounded-lg"
        onClick={(e) => e.stopPropagation()}
      />
      <a
        href={src}
        download
        onClick={(e) => e.stopPropagation()}
        className="absolute bottom-4 right-4 px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors flex items-center gap-2 text-xs"
      >
        <Download className="w-3.5 h-3.5" />
        Download
      </a>
    </div>,
    document.body
  );
}

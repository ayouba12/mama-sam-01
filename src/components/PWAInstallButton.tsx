import React, { useState } from 'react';
import { Download, Share, PlusSquare, ChevronRight, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface PWAInstallButtonProps {
  canInstall: boolean;
  isIOS?: boolean;
  onInstall: () => Promise<boolean>;
  variant?: 'header' | 'footer' | 'drawer';
  onAfterPrompt?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  canInstall,
  isIOS = false,
  onInstall,
  variant = 'header',
  onAfterPrompt
}) => {
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (!canInstall && !isIOS) return null;

  const handleClick = async () => {
    if (canInstall) {
      await onInstall();
      onAfterPrompt?.();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      {variant === 'drawer' ? (
        <button
          type="button"
          onClick={handleClick}
          className="col-span-2 min-h-[48px] px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[#124b2e] flex items-center justify-between gap-2 text-xs font-bold active:scale-[0.98] transition-transform cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <BrandLogo className="w-6 h-6" />
            <span>Installa App Mama Sam sulla Schermata Home</span>
          </span>
          <ChevronRight className="w-4 h-4 shrink-0" />
        </button>
      ) : variant === 'footer' ? (
        <button
          type="button"
          onClick={handleClick}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-900/60 hover:bg-emerald-800 text-emerald-200 border border-emerald-700/60 text-[11px] font-semibold transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-emerald-400" />
          <span>Installa App Mama Sam</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#124b2e] text-xs font-semibold transition-colors cursor-pointer"
          title="Installa l'app Mama Sam sul tuo dispositivo"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Installa App</span>
        </button>
      )}

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Installa Mama Sam su iPhone e iPad"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-stone-200 text-slate-800">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-3">
                <BrandLogo className="w-12 h-12" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Installa Mama Sam</h3>
                  <p className="text-[11px] text-slate-500">Aggiungi alla schermata Home</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-stone-100 cursor-pointer"
                aria-label="Chiudi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="space-y-2.5 text-xs text-slate-700 bg-stone-50 p-3.5 rounded-xl border border-stone-200">
              <li className="flex items-center gap-2">
                <Share className="w-4 h-4 text-[#124b2e] shrink-0" />
                <span>1. Tocca l&apos;icona <strong>Condividi</strong> nella barra di Safari.</span>
              </li>
              <li className="flex items-center gap-2">
                <PlusSquare className="w-4 h-4 text-[#124b2e] shrink-0" />
                <span>2. Scorri e tocca <strong>Aggiungi alla schermata Home</strong>.</span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => {
                setShowIOSGuide(false);
                onAfterPrompt?.();
              }}
              className="mt-4 w-full py-2.5 rounded-xl bg-[#124b2e] hover:bg-[#0e3b24] text-white text-xs font-bold cursor-pointer"
            >
              Ho capito
            </button>
          </div>
        </div>
      )}
    </>
  );
};

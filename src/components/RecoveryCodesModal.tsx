import { useState } from 'react';
import { Check, Copy, Download, ShieldAlert } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';

interface RecoveryCodesModalProps {
  codes: string[];
  onClose: () => void;
}

export function RecoveryCodesModal({ codes, onClose }: RecoveryCodesModalProps) {
  const { lang } = usePreferences();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleDownload = () => {
    const content = [
      'Discography & Rating Tracker — Recovery Codes',
      lang === 'uk'
        ? 'Збережіть ці одноразові коди у надійному місці. Кожен код працює лише один раз для відновлення пароля.'
        : 'Store these single-use codes safely. Each code works once to reset your password.',
      '',
      ...codes,
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl bg-[#13151c] border border-white/15 shadow-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#e09f5a]/15 border border-[#e09f5a]/35 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-[#e09f5a]" />
          </div>
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">
              {lang === 'uk' ? 'Резервні коди відновлення' : 'Backup Recovery Codes'}
            </h2>
            <p className="text-xs text-[#9ca3af] mt-0.5 leading-relaxed">
              {lang === 'uk'
                ? 'Ці 8 одноразових кодів показуються лише зараз. Збережіть їх, щоб відновити пароль без електронної пошти.'
                : 'These 8 single-use codes are shown only once. Save them to reset your password if you forget it.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[#0b0c10] border border-white/[0.08] p-3">
          {codes.map((code) => (
            <div
              key={code}
              className="px-2.5 py-1.5 rounded-lg bg-[#13151c] border border-white/[0.06] font-mono-num text-xs sm:text-sm font-semibold text-center text-[#f3efe6] tracking-wider"
            >
              {code}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="flex-1 h-9 px-3 rounded-xl bg-white/[0.07] hover:bg-white/12 text-xs font-medium text-[#f3efe6] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#5fb38e]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>
              {copied
                ? lang === 'uk' ? 'Скопійовано' : 'Copied'
                : lang === 'uk' ? 'Скопіювати' : 'Copy all'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="flex-1 h-9 px-3 rounded-xl bg-white/[0.07] hover:bg-white/12 text-xs font-medium text-[#f3efe6] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{lang === 'uk' ? 'Завантажити .txt' : 'Download .txt'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full h-10 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10] text-sm font-semibold cursor-pointer transition-colors"
        >
          {lang === 'uk' ? 'Я зберіг коди' : 'I saved these codes'}
        </button>
      </div>
    </div>
  );
}

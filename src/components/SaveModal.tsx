import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileJson,
  Info,
  Upload,
  X,
} from 'lucide-react';
import { useGameStore } from '../store/useGameStore';

interface SaveModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SaveModal({ isOpen, onClose }: SaveModalProps) {
  const tick = useGameStore((s) => s.tick);
  const exportSaveJson = useGameStore((s) => s.exportSaveJson);
  const importSaveJson = useGameStore((s) => s.importSaveJson);

  const [exportJson, setExportJson] = useState('');
  const [importText, setImportText] = useState('');
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setExportJson(exportSaveJson());
    setFeedback(null);
    setCopied(false);
  }, [isOpen, exportSaveJson]);

  if (!isOpen) {
    return null;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportJson);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setFeedback({
        type: 'error',
        message: 'Não foi possível copiar automaticamente. Selecione o texto e copie manualmente.',
      });
    }
  };

  const handleDownload = () => {
    const blob = new Blob([exportJson], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dominion-v4-save-tick-${tick}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
        setFeedback(null);
      }
    };
    reader.onerror = () => {
      setFeedback({
        type: 'error',
        message: 'Falha ao ler o arquivo selecionado.',
      });
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleImport = () => {
    const trimmed = importText.trim();
    if (!trimmed) {
      setFeedback({
        type: 'error',
        message: 'Cole um JSON de save válido ou carregue um arquivo .json antes de importar.',
      });
      return;
    }

    const result = importSaveJson(trimmed);
    if (result.ok) {
      setExportJson(exportSaveJson());
      setFeedback({
        type: 'success',
        message: 'Save v4 importado e validado com sucesso! Estado completo restaurado.',
      });
    } else {
      setFeedback({
        type: 'error',
        message: result.error ?? 'JSON inválido ou incompatível com o formato Save v4.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#04060a]/80 backdrop-blur-sm flex items-center justify-center p-4 animate-panel-fade"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-modal-title"
    >
      <div
        className="w-full max-w-2xl hud-panel-solid rounded-sm flex flex-col max-h-[88vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#222c3c] flex items-center justify-between bg-[#0d131d]/90">
          <div className="flex items-center gap-2.5">
            <FileJson className="h-4 w-4 text-[#d4a359]" />
            <h2
              id="save-modal-title"
              className="font-mono text-xs font-bold uppercase tracking-[0.16em] text-slate-100"
            >
              Gerenciar Save // JSON (v4)
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-7 w-7 rounded-sm border border-[#222c3c] bg-[#080c12] hover:border-[#d4a359]/60 hover:text-[#e8c27d] text-slate-400 flex items-center justify-center transition-colors"
            title="Fechar [Esc]"
            aria-label="Fechar modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-5">
          <div className="rounded-sm border border-[#222c3c] bg-[#0d131d]/75 px-3 py-2 text-[11px] text-slate-300 leading-relaxed">
            O snapshot <strong className="text-[#e8c27d] font-mono">v4</strong> preserva integralmente o mundo multi-bioma{' '}
            <strong className="font-mono text-slate-100">96×66</strong>, depósitos finitos (incluindo Ouro e Diamante),
            muralhas evoluíveis e torres, <strong className="text-purple-300">Árvore Tecnológica</strong>, impostos e PIB,
            configurações de dificuldade/IA, seu <strong className="text-[#f2d399]">Capitão</strong>, 5 países rivais,
            Porto Espacial e toda a Crônica da Civilização.
          </div>

          {/* Export Section */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-mono text-[11px] font-bold uppercase tracking-widest text-slate-300">
                Exportar Snapshot Atual
              </h3>
              <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                TICK #{tick}
              </span>
            </div>

            <textarea
              readOnly
              value={exportJson}
              rows={6}
              className="w-full rounded-sm border border-[#222c3c] bg-[#080c12] p-2.5 font-mono text-[11px] text-slate-300 focus:outline-none focus:border-[#d4a359]/60 resize-y"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="h-8 px-3 rounded-sm border border-[#2b384c] bg-[#0d131d] hover:bg-[#141d2b] hover:border-[#d4a359]/60 text-slate-100 font-mono text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Copiado!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[#d4a359]" />
                    <span>Copiar JSON</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownload}
                className="h-8 px-3 rounded-sm border border-[#d4a359]/65 bg-[#d4a359]/15 hover:bg-[#d4a359]/25 text-[#f2d399] font-mono text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Baixar dominion-v4-save-tick-{tick}.json</span>
              </button>
            </div>
          </section>

          <div className="hud-brass-line opacity-40" />

          {/* Import Section */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-mono text-[11px] font-bold uppercase tracking-widest text-slate-300">
                Importar Save JSON
              </h3>

              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-7 px-2.5 rounded-sm border border-[#2b384c] bg-[#0d131d] hover:bg-[#141d2b] hover:border-sky-500/50 text-slate-300 font-mono text-[11px] flex items-center gap-1.5 transition-colors"
                >
                  <Upload className="h-3 w-3 text-sky-400" />
                  <span>Carregar arquivo .json</span>
                </button>
              </div>
            </div>

            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              rows={5}
              placeholder='Cole aqui o conteúdo JSON exportado (ex: {"version":4,...})'
              className="w-full rounded-sm border border-[#222c3c] bg-[#080c12] p-2.5 font-mono text-[11px] text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-[#d4a359]/65 resize-y"
            />

            {feedback && (
              <div
                className={`p-2.5 rounded-sm border text-xs flex items-start gap-2 ${
                  feedback.type === 'success'
                    ? 'border-emerald-500/50 bg-emerald-950/40 text-emerald-300'
                    : 'border-red-500/50 bg-red-950/40 text-red-300'
                }`}
              >
                {feedback.type === 'success' ? (
                  <Check className="h-4 w-4 shrink-0 mt-0.5 text-emerald-400" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
                )}
                <span>{feedback.message}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={handleImport}
                className="h-8 px-4 rounded-sm border border-emerald-400 bg-emerald-500 hover:bg-emerald-400 text-[#090d14] font-mono text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Importar Save</span>
              </button>

              {importText.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setImportText('');
                    setFeedback(null);
                  }}
                  className="h-8 px-3 rounded-sm border border-[#222c3c] bg-[#0d131d] hover:bg-[#141d2b] text-slate-400 font-mono text-xs transition-colors"
                >
                  Limpar Campo
                </button>
              )}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-[#222c3c] bg-[#080c12]/90 flex items-center gap-2 text-[11px] text-slate-400">
          <Info className="h-3.5 w-3.5 text-sky-400 shrink-0" />
          <span>
            Seu progresso também é salvo automaticamente no navegador via{' '}
            <code className="font-mono text-slate-300">localStorage</code> (Save v4 completo).
          </span>
        </div>
      </div>
    </div>
  );
}

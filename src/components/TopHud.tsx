import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Anvil,
  Coins,
  Cpu,
  Gem,
  Layers,
  Mountain,
  Pause,
  RotateCcw,
  Save,
  Settings,
  Trees,
  Users,
  Wheat,
  X,
  Zap,
} from 'lucide-react';
import { TOWN_HALL_UPGRADES } from '../data/buildings';
import { DIFFICULTIES } from '../data/difficulty';
import { getResourcesForEra, RESOURCES } from '../data/resources';
import { hasEnoughResources } from '../engine/simulation';
import { useGameStore } from '../store/useGameStore';
import type { EraId, GameSpeed, ResourceId } from '../types/game';

interface TopHudProps {
  onOpenSaveModal: () => void;
  onOpenSettingsModal: () => void;
  onOpenTechModal: () => void;
}

const ERA_BADGE_LABELS: Record<EraId, string> = {
  1: 'ERA I • VILA',
  2: 'ERA II • RURAL',
  3: 'ERA III • METRÓPOLE',
  4: 'ERA IV • NAÇÃO',
  5: 'ERA V • PLANETÁRIO',
};

const SPEED_OPTIONS: { value: GameSpeed; label: string; title: string }[] = [
  { value: 0, label: 'PAUSE', title: 'Pausar simulação [Espaço]' },
  { value: 1, label: '1x', title: 'Velocidade normal (1 tick/s)' },
  { value: 2, label: '2x', title: 'Velocidade rápida (2 ticks/s)' },
  { value: 5, label: '5x', title: 'Velocidade máxima (5 ticks/s)' },
];

function ResourceIcon({ id, className }: { id: ResourceId; className?: string }) {
  switch (id) {
    case 'wood':
      return <Trees className={className} />;
    case 'stone':
      return <Mountain className={className} />;
    case 'food':
      return <Wheat className={className} />;
    case 'copper':
      return <Cpu className={className} />;
    case 'iron':
      return <Anvil className={className} />;
    case 'steel':
      return <Layers className={className} />;
    case 'gold':
      return <Coins className={className} />;
    case 'diamond':
      return <Gem className={className} />;
  }
}

function DominionCrest() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0"
      fill="none"
      aria-hidden="true"
    >
      {/* Outer cartographic compass ring */}
      <polygon
        points="12,1.5 21,6.75 21,17.25 12,22.5 3,17.25 3,6.75"
        stroke="#d4a359"
        strokeWidth="1.25"
        fill="rgba(212, 163, 89, 0.08)"
      />
      {/* Cardinal ticks */}
      <path
        d="M12 3.5V6M12 18V20.5M4.8 12H7.2M16.8 12H19.2"
        stroke="#d4a359"
        strokeWidth="1.1"
        strokeOpacity="0.7"
      />
      {/* Central crown diamond */}
      <polygon
        points="12,6.5 16,12 12,17.5 8,12"
        fill="#e8c27d"
        fillOpacity="0.92"
      />
      <polygon points="12,9.3 13.9,12 12,14.7 10.1,12" fill="#090d14" />
    </svg>
  );
}

function formatRate(rate: number): string {
  if (Math.abs(rate) < 0.05) {
    return '0';
  }
  const sign = rate > 0 ? '+' : '';
  return `${sign}${rate.toFixed(1)}`;
}

export function TopHud({
  onOpenSaveModal,
  onOpenSettingsModal,
}: TopHudProps) {
  const tick = useGameStore((s) => s.tick);
  const currentEra = useGameStore((s) => s.currentEra);
  const speed = useGameStore((s) => s.speed);
  const settings = useGameStore((s) => s.settings);
  const activePlanetId = useGameStore((s) => s.activePlanetId);
  const planets = useGameStore((s) => s.planets);
  const setSpeed = useGameStore((s) => s.setSpeed);
  const selectTile = useGameStore((s) => s.selectTile);
  const selectUnits = useGameStore((s) => s.selectUnits);
  const selectEnemyStructure = useGameStore((s) => s.selectEnemyStructure);
  const focusCameraOn = useGameStore((s) => s.focusCameraOn);
  const resetGame = useGameStore((s) => s.resetGame);

  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    if (!confirmingReset) return;
    const timer = window.setTimeout(() => {
      setConfirmingReset(false);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [confirmingReset]);

  const planet = planets[activePlanetId];
  if (!planet) {
    return null;
  }

  const baseResources = getResourcesForEra(currentEra);
  const displayedResources =
    currentEra >= 2 && !baseResources.some((r) => r.id === 'gold')
      ? [...baseResources, RESOURCES.gold]
      : baseResources;

  const { population, energy, nation } = planet;
  const diffCfg = DIFFICULTIES[settings.difficulty];
  const showEnergyBadge = currentEra >= 3 || energy.consumed > 0;

  const nextTownHallUpgrade = TOWN_HALL_UPGRADES[planet.townHallLevel];
  const canUpgradeEra = nextTownHallUpgrade
    ? hasEnoughResources(planet.resources, nextTownHallUpgrade.cost)
    : false;

  const handleFocusTownHall = () => {
    selectUnits([]);
    selectEnemyStructure(null);
    selectTile(planet.townHallCoord);
    focusCameraOn(planet.townHallCoord.x, planet.townHallCoord.y);
  };

  const handleResetClick = () => {
    if (!confirmingReset) {
      setConfirmingReset(true);
      return;
    }
    resetGame();
    setConfirmingReset(false);
  };

  return (
    <header className="relative z-30 h-12 shrink-0 border-b border-[#222c3c] bg-[#090d14]/95 backdrop-blur-md px-3 flex items-center justify-between gap-2 select-none shadow-[0_4px_20px_rgba(0,0,0,0.45)]">
      {/* Subtle top brass hairline */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#d4a359]/35 to-transparent" />

      {/* LEFT: Distinctive Brand + Era Badge + Difficulty Pill */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="flex items-center gap-2 pr-2.5 border-r border-[#222c3c]">
          <DominionCrest />
          <span className="font-mono text-xs font-bold tracking-[0.24em] text-slate-100">
            DOMINION
          </span>
        </div>

        <button
          type="button"
          onClick={handleFocusTownHall}
          className={`h-7 px-2.5 rounded-sm border font-mono text-[10px] font-bold tracking-[0.12em] uppercase flex items-center gap-1.5 whitespace-nowrap transition-colors ${
            canUpgradeEra
              ? 'border-[#d4a359] bg-[#d4a359]/18 hover:bg-[#d4a359]/28 text-[#f2d399]'
              : 'border-[#d4a359]/45 bg-[#0d131d] hover:border-[#d4a359]/80 hover:bg-[#141d2b] text-[#e8c27d]'
          }`}
          title={
            canUpgradeEra && nextTownHallUpgrade
              ? `Evolução para Era ${nextTownHallUpgrade.targetEra} pronta! Clique para abrir a Prefeitura [H]`
              : 'Abrir e focar a Prefeitura [H]'
          }
        >
          {canUpgradeEra && (
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse shrink-0" />
          )}
          <span>{ERA_BADGE_LABELS[currentEra]}</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettingsModal}
          className={`hidden md:inline-flex h-7 px-2 rounded-sm border font-mono text-[10px] font-semibold uppercase tracking-wider items-center whitespace-nowrap transition-all hover:brightness-125 ${diffCfg.colorClass}`}
          title={`Dificuldade: ${diffCfg.name} — Clique para abrir Configurações`}
        >
          {diffCfg.name}
        </button>
      </div>

      {/* CENTER: Unified Resource Strip + Population + Energy */}
      <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto py-0.5">
        {/* Single clean inline Resource Strip */}
        <div className="hud-pill rounded-sm flex items-center divide-x divide-[#1c2535] shrink-0">
          {displayedResources.map((res) => {
            const amount = planet.resources[res.id];
            const rate = planet.productionRates[res.id];
            const isFoodWarning =
              res.id === 'food' && (rate < -0.05 || population.isStarving);

            const rateClass =
              rate > 0.05
                ? 'text-emerald-400'
                : rate < -0.05
                  ? 'text-red-400 font-bold'
                  : 'text-slate-500';

            const tooltipText =
              res.id === 'food'
                ? `${res.name} (${res.rarityLabel}) — ${res.origin} | Consumo: -${population.foodConsumptionPerTick.toFixed(1)}/s | Saldo: ${formatRate(rate)}/s`
                : res.id === 'gold'
                  ? `${res.name} (${res.rarityLabel}) — Impostos: +${nation.taxGoldPerTick.toFixed(2)}/s | Total: ${formatRate(rate)}/s`
                  : `${res.name} (${res.rarityLabel}) — ${res.origin} | Taxa: ${formatRate(rate)}/s`;

            return (
              <div
                key={res.id}
                className={`h-7 px-2 flex items-center gap-1.5 transition-colors ${
                  isFoodWarning ? 'bg-red-950/50 text-red-200' : ''
                }`}
                title={tooltipText}
              >
                <span
                  className="flex items-center justify-center shrink-0"
                  style={{ color: isFoodWarning ? '#f87171' : res.accentHex }}
                >
                  <ResourceIcon id={res.id} className="h-3.5 w-3.5" />
                </span>
                <span className="font-mono text-[11px] font-bold tabular-nums text-slate-100 leading-none">
                  {Math.floor(amount).toLocaleString('pt-BR')}
                </span>
                <span
                  className={`font-mono text-[9.5px] tabular-nums leading-none ${rateClass}`}
                >
                  {formatRate(rate)}
                </span>
                {isFoodWarning && (
                  <AlertTriangle className="h-3 w-3 text-red-400 shrink-0 animate-pulse" />
                )}
              </div>
            );
          })}
        </div>

        {/* Compact Population Pill */}
        <div
          className={`h-7 px-2 rounded-sm border flex items-center gap-1.5 font-mono text-[11px] tabular-nums shrink-0 transition-colors ${
            population.isStarving
              ? 'border-red-500/80 bg-red-950/50 text-red-200 animate-pulse'
              : 'border-[#222c3c] bg-[#0d131d]/90 text-slate-100'
          }`}
          title={
            population.isStarving
              ? `FOME! População ${population.current}/${population.housingCap} | Consumo ${population.foodConsumptionPerTick.toFixed(1)}/s — Construa Fazendas ou negocie Alimento!`
              : `População: ${population.current}/${population.housingCap} | Crianças: ${population.childrenCount}, Adultos: ${population.adultsCount}, Idosos: ${population.eldersCount} | Trabalho: ${Math.round(population.efficiency * 100)}%`
          }
        >
          {population.isStarving ? (
            <AlertTriangle className="h-3.5 w-3.5 text-red-400 shrink-0" />
          ) : (
            <Users className="h-3.5 w-3.5 text-sky-400 shrink-0" />
          )}
          <span className="font-bold whitespace-nowrap">
            {population.current}
            <span className="text-slate-600 mx-[1px]">/</span>
            <span className="text-slate-400 font-medium">{population.housingCap}</span>
          </span>
        </div>

        {/* Compact Energy Pill (Era 3+ or when consuming MW) */}
        {showEnergyBadge && (
          <div
            className={`h-7 px-2 rounded-sm border flex items-center gap-1.5 font-mono text-[11px] tabular-nums shrink-0 transition-colors ${
              energy.hasDeficit
                ? 'border-red-500 bg-red-950/65 text-red-200 animate-pulse'
                : 'border-sky-500/40 bg-sky-950/25 text-sky-200'
            }`}
            title={
              energy.hasDeficit
                ? `APAGÃO! Produção ${energy.produced} MW vs Consumo ${energy.consumed} MW (Eficiência ${Math.round(energy.efficiency * 100)}%). Construa Usinas Elétricas!`
                : `Rede Elétrica: ${energy.produced} MW gerados / ${energy.consumed} MW consumidos (Saldo +${energy.net} MW)`
            }
          >
            <Zap
              className={`h-3.5 w-3.5 shrink-0 ${
                energy.hasDeficit ? 'text-red-400' : 'text-sky-400'
              }`}
            />
            <span className="font-bold whitespace-nowrap">
              {energy.produced}/{energy.consumed}
              <span className="text-[9px] font-semibold opacity-75 ml-0.5">MW</span>
            </span>
          </div>
        )}
      </div>

      {/* RIGHT: Speed Cluster + Tick + Icon-only Utility Buttons */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Speed Segmented Control + Compact Tick */}
        <div className="flex items-center rounded-sm border border-[#222c3c] bg-[#0d131d] overflow-hidden">
          {SPEED_OPTIONS.map((opt) => {
            const isActive = speed === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setSpeed(opt.value)}
                title={opt.title}
                aria-label={opt.title}
                className={`h-7 px-2 font-mono text-[10px] font-bold transition-colors flex items-center justify-center border-r border-[#1c2535] ${
                  isActive
                    ? opt.value === 0
                      ? 'bg-red-500 text-[#090d14]'
                      : 'bg-[#d4a359] text-[#090d14]'
                    : 'text-slate-400 hover:bg-[#141d2b] hover:text-slate-100'
                }`}
              >
                {opt.value === 0 ? <Pause className="h-3 w-3" /> : opt.label}
              </button>
            );
          })}
          <div
            className="h-7 px-2 flex items-center font-mono text-[10px] font-semibold tabular-nums text-slate-400 bg-[#080c12]"
            title={`Relógio de simulação: Tick #${tick}`}
          >
            <span className="text-[#d4a359]/80 mr-0.5">T:</span>
            <span className="text-slate-200">{String(tick).padStart(4, '0')}</span>
          </div>
        </div>

        {/* Icon-only utility buttons */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenSettingsModal}
            className="h-7 w-7 rounded-sm border border-[#222c3c] bg-[#0d131d] hover:border-[#d4a359]/60 hover:bg-[#141d2b] text-slate-300 hover:text-[#e8c27d] flex items-center justify-center transition-colors"
            title="Configurações & Dificuldade"
            aria-label="Configurações e Dificuldade"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onOpenSaveModal}
            className="h-7 w-7 rounded-sm border border-[#222c3c] bg-[#0d131d] hover:border-[#d4a359]/60 hover:bg-[#141d2b] text-slate-300 hover:text-[#e8c27d] flex items-center justify-center transition-colors"
            title="Salvar / Importar JSON (v4)"
            aria-label="Salvar ou importar JSON"
          >
            <Save className="h-3.5 w-3.5" />
          </button>

          {/* Reset with compact 2-step inline confirmation */}
          <div className="flex items-center">
            <button
              type="button"
              onClick={handleResetClick}
              className={`h-7 rounded-sm border font-mono text-[10px] font-bold flex items-center justify-center gap-1 transition-all ${
                confirmingReset
                  ? 'px-2 border-red-400 bg-red-600 hover:bg-red-500 text-slate-950 rounded-r-none'
                  : 'w-7 border-[#222c3c] bg-[#0d131d] hover:border-red-500/60 hover:bg-red-950/40 text-slate-400 hover:text-red-300'
              }`}
              title={
                confirmingReset
                  ? 'Clique novamente para confirmar e gerar um novo mapa'
                  : 'Novo Mapa (Reiniciar simulação)'
              }
              aria-label="Novo Mapa"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              {confirmingReset && <span>Confirmar?</span>}
            </button>
            {confirmingReset && (
              <button
                type="button"
                onClick={() => setConfirmingReset(false)}
                className="h-7 w-6 rounded-sm rounded-l-none border border-l-0 border-[#2b384c] bg-[#0d131d] hover:bg-[#141d2b] text-slate-400 hover:text-slate-100 flex items-center justify-center transition-colors"
                title="Cancelar reinício"
                aria-label="Cancelar reinício"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

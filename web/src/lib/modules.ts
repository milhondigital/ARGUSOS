import {
  Bot, FileText, GitCompareArrows, Globe2, LayoutDashboard, Plug, Radar, ScanEye, ScrollText,
  Search, Share2, ShieldCheck, type LucideIcon,
} from "lucide-react";

interface Module { id: string; label: string; what: string; icon: LucideIcon; alias: string }

export const MODULES = [
  { id: "dashboard", label: "Dashboard", what: "Situação global", icon: LayoutDashboard, alias: "painel" },
  { id: "search", label: "ARGUS Search", what: "Pesquisa em fontes públicas", icon: Search, alias: "pesquisa" },
  { id: "map", label: "ARGUS Map", what: "Inteligência geográfica", icon: Globe2, alias: "mapa" },
  { id: "vision", label: "ARGUS Vision", what: "Imagens e metadados", icon: ScanEye, alias: "imagens" },
  { id: "intel", label: "ARGUS Intel", what: "Cruzamento de informações", icon: GitCompareArrows, alias: "cruzamento" },
  { id: "connect", label: "ARGUS Connect", what: "Relações entre organizações", icon: Share2, alias: "relacoes" },
  { id: "monitor", label: "ARGUS Monitor", what: "Notícias, eventos e domínios", icon: Radar, alias: "monitoramento" },
  { id: "sentinel", label: "ARGUS Sentinel", what: "Dispositivos autorizados", icon: ShieldCheck, alias: "dispositivos" },
  { id: "ai", label: "ARGUS AI", what: "Agente de inteligência", icon: Bot, alias: "agente" },
  { id: "reports", label: "ARGUS Reports", what: "Relatórios", icon: FileText, alias: "relatorios" },
  { id: "auditoria", label: "Histórico e auditoria", what: "Registro de ações", icon: ScrollText, alias: "historico" },
  { id: "integracoes", label: "Integrações", what: "Fontes de dados", icon: Plug, alias: "fontes" },
] as const satisfies readonly Module[];

export type ModuleId = (typeof MODULES)[number]["id"];
export const isModule = (id: string): id is ModuleId => MODULES.some((m) => m.id === id);

import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import {
  GENUI_LIMITS,
  componentAvailableIn,
  componentSpec,
  propString,
  type GenUIComponent,
  type GenUISpec,
  type GenUISurface,
} from '@/lib/genui';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui';
import { GenUICard, GenUIGrid, GenUIStack } from './components/GenUILayout';
import { GenUIChart, GenUITable } from './components/GenUIData';
import {
  GenUICandlestick,
  GenUIFunnel,
  GenUIGauge,
  GenUIHeatmap,
  GenUIRadar,
  GenUIScatter,
  GenUIWaterfall,
} from './components/GenUICharts';
import { GenUIMindmap, GenUIMindmapExplorer } from './components/GenUIMindmap';
import { GenUIChecklist, GenUISection, GenUISource, GenUIText } from './components/GenUIStructure';
import {
  GenUIBadge,
  GenUICallout,
  GenUICode,
  GenUIDivider,
  GenUIImage,
  GenUIKeyValue,
  GenUILink,
  GenUIList,
  GenUIProgress,
  GenUIQuote,
  GenUIStat,
  GenUISteps,
  GenUITimeline,
} from './components/GenUIBlocks';
import { GenUIActions } from './GenUIActions';
import { GenUIChoices } from './GenUIChoices';
import { GenUIReveal } from './GenUIReveal';
import { pluginGenuiComponent } from '@/lib/genui/extension';
import { PluginGenuiView } from '@/components/plugins/ui/PluginGenuiView';
import {
  GenUIEntityCard,
  GenUIEventCard,
  GenUIGallery,
  GenUILinkPreview,
  GenUIMapCard,
  GenUINewsFeed,
  GenUIProductCard,
  GenUIVideoCard,
} from './components/GenUIWebCards';
import {
  GenUIActivityFeed,
  GenUIComparison,
  GenUICodeDiff,
  GenUIFileChanges,
  GenUITerminal,
  GenUITestRun,
} from './components/GenUIWorkCards';
import { GenUIAgentCard } from './components/GenUIAgentCard';
import { cardHasActions, cardRole } from './genuiVariants';
import { GenUICarousel, GenUIFlashcards, GenUIQuiz, GenUIWalkthrough } from './components/GenUIInteractions';
import {
  GenUIAnnotatedCode,
  GenUIConceptMap,
  GenUIExamplePair,
  GenUIGlossary,
  GenUILesson,
  GenUIProsCons,
} from './components/GenUIDidactic';
import { GenUIDiagram, GenUIEquation } from './components/GenUIMathDiagram';
import {
  GenUIAgentActionCard,
  GenUIAgentMessage,
  GenUIAppCall,
  GenUIHandoffCard,
  GenUIRoutineCard,
  GenUIRoutineRuns,
  GenUITaskBoard,
  GenUITaskCard,
  GenUITeamPulse,
} from './components/GenUIAgentSurfaces';

interface RenderNodeProps {
  node: GenUIComponent;
  depth: number;
  surface: GenUISurface;
}

/** Fallback discreto: nunca descartar um componente em silêncio. */
function GenUIFallback({ message }: { message: string }) {
  return (
    <p className="genui-empty genui-reveal px-3 py-2.5 text-xs">
      {message}
    </p>
  );
}

function renderChildren(node: GenUIComponent, depth: number, surface: GenUISurface) {
  return node.children?.map((child, index) => (
    <GenUINode key={index} node={child} depth={depth + 1} surface={surface} />
  ));
}

function GenUINode({ node, depth, surface }: RenderNodeProps) {
  const { t } = useTranslation('genui');
  if (depth > GENUI_LIMITS.depth) {
    return <GenUIFallback message={t('renderer.depthExceeded')} />;
  }

  const children = renderChildren(node, depth, surface);
  const props = node.props;

  if (typeof node.type === 'string' && node.type.startsWith('plugin:')) {
    const entry = pluginGenuiComponent(node.type);
    if (!entry) {
      return <GenUIFallback message={t('renderer.unsupportedComponent', { type: String(node.type) })} />;
    }
    return <PluginGenuiView entry={entry} props={{ ...(props ?? {}) }} />;
  }

  // Defesa em profundidade para specs construídos fora do `parseGenUI`: um
  // componente exclusivo dos Agentes nunca aparece nos layouts Chat/Code.
  const definition = componentSpec(node.type);
  if (definition && !componentAvailableIn(definition, surface)) {
    return <GenUIFallback message={t('renderer.surfaceUnavailable', { type: String(node.type) })} />;
  }

  switch (node.type) {
    case 'card':
      return (
        <GenUICard props={props} role={cardRole(node)} hasActions={cardHasActions(node)}>
          {children}
        </GenUICard>
      );
    case 'stack':
      return <GenUIStack props={props}>{children}</GenUIStack>;
    case 'grid':
      return <GenUIGrid props={props}>{children}</GenUIGrid>;
    case 'tabs':
      return <GenUITabs node={node} depth={depth} surface={surface} />;
    case 'reveal':
      return <GenUIReveal props={props}>{children}</GenUIReveal>;
    case 'section':
      return <GenUISection props={props}>{children}</GenUISection>;
    case 'text':
      return <GenUIText props={props} />;
    case 'source':
      return <GenUISource props={props} />;
    case 'choices':
      return <GenUIChoices props={props} />;
    case 'checklist':
      return <GenUIChecklist props={props} />;
    case 'table':
      return <GenUITable props={props} />;
    case 'chart':
      return <GenUIChart props={props} />;
    case 'gauge':
      return <GenUIGauge props={props} />;
    case 'funnel':
      return <GenUIFunnel props={props} />;
    case 'waterfall':
      return <GenUIWaterfall props={props} />;
    case 'heatmap':
      return <GenUIHeatmap props={props} />;
    case 'scatter':
      return <GenUIScatter props={props} />;
    case 'radar':
      return <GenUIRadar props={props} />;
    case 'candlestick':
      return <GenUICandlestick props={props} />;
    case 'mindmap':
      return <GenUIMindmap props={props} />;
    case 'mindmapExplorer':
      return <GenUIMindmapExplorer props={props} />;
    case 'stat':
      return <GenUIStat props={props} />;
    case 'progress':
      return <GenUIProgress props={props} />;
    case 'timeline':
      return <GenUITimeline props={props} />;
    case 'steps':
      return <GenUISteps props={props} />;
    case 'callout':
      return <GenUICallout props={props}>{children}</GenUICallout>;
    case 'quote':
      return <GenUIQuote props={props}>{children}</GenUIQuote>;
    case 'code':
      return <GenUICode props={props} />;
    case 'list':
      return <GenUIList props={props} />;
    case 'image':
      return <GenUIImage props={props} />;
    case 'badge':
      return <GenUIBadge props={props} />;
    case 'divider':
      return <GenUIDivider props={props} />;
    case 'link':
      return <GenUILink props={props} />;
    case 'keyvalue':
      return <GenUIKeyValue props={props} />;
    case 'actions':
      return <GenUIActions props={props} />;
    case 'videoCard':
      return <GenUIVideoCard props={props} />;
    case 'newsFeed':
      return <GenUINewsFeed props={props} />;
    case 'linkPreview':
      return <GenUILinkPreview props={props} />;
    case 'gallery':
      return <GenUIGallery props={props} />;
    case 'productCard':
      return <GenUIProductCard props={props} />;
    case 'entityCard':
      return <GenUIEntityCard props={props} />;
    case 'eventCard':
      return <GenUIEventCard props={props} />;
    case 'mapCard':
      return <GenUIMapCard props={props} />;
    case 'comparison':
      return <GenUIComparison props={props} />;
    case 'codeDiff':
      return <GenUICodeDiff props={props} />;
    case 'terminal':
      return <GenUITerminal props={props} />;
    case 'fileChanges':
      return <GenUIFileChanges props={props} />;
    case 'testRun':
      return <GenUITestRun props={props} />;
    case 'agentCard':
      return <GenUIAgentCard props={props}>{children}</GenUIAgentCard>;
    case 'agentActionCard':
      return <GenUIAgentActionCard props={props}>{children}</GenUIAgentActionCard>;
    case 'taskCard':
      return <GenUITaskCard props={props}>{children}</GenUITaskCard>;
    case 'taskBoard':
      return <GenUITaskBoard props={props} />;
    case 'handoffCard':
      return <GenUIHandoffCard props={props} />;
    case 'agentMessage':
      return <GenUIAgentMessage props={props} />;
    case 'routineCard':
      return <GenUIRoutineCard props={props} />;
    case 'routineRuns':
      return <GenUIRoutineRuns props={props} />;
    case 'appCall':
      return <GenUIAppCall props={props} />;
    case 'teamPulse':
      return <GenUITeamPulse props={props} />;
    case 'activityFeed':
      return <GenUIActivityFeed props={props} />;
    case 'quiz':
      return <GenUIQuiz props={props} />;
    case 'flashcards':
      return <GenUIFlashcards props={props} />;
    case 'carousel':
      return <GenUICarousel props={props} />;
    case 'walkthrough':
      return <GenUIWalkthroughNode node={node} depth={depth} surface={surface} />;
    case 'lesson':
      return <GenUILesson props={props} />;
    case 'glossary':
      return <GenUIGlossary props={props} />;
    case 'examplePair':
      return <GenUIExamplePair props={props} />;
    case 'prosCons':
      return <GenUIProsCons props={props} />;
    case 'conceptMap':
      return <GenUIConceptMap props={props} />;
    case 'equation':
      return <GenUIEquation props={props} />;
    case 'diagram':
      return <GenUIDiagram props={props} />;
    case 'annotatedCode':
      return <GenUIAnnotatedCode props={props} />;
    default:
      // O parser já rejeita tipos fora da whitelist; este ramo é só uma rede de
      // segurança para specs construídos fora do parseGenUI.
      return <GenUIFallback message={t('renderer.unsupportedComponent', { type: String(node.type) })} />;
  }
}

/** `tabs` maps each child component into a panel; the tab label comes from `props.label`. */
function GenUITabs({ node, depth, surface }: RenderNodeProps) {
  const { t } = useTranslation('genui');
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const panels = node.children ?? [];
  if (!panels.length) return <GenUIFallback message={t('renderer.emptyTabs')} />;

  return (
    <Tabs defaultValue={`${baseId}-0`} className="genui-tabs w-full">
      {/* Rail compacto (padrão context trigger/CompactRail): uma única pílula
          com separadores finos e indicador deslizante por cima. */}
      <TabsList className="genui-tabs-list mb-3 max-w-full flex-nowrap justify-start overflow-x-auto p-0.5 scrollbar-none">
        {panels.map((panel, index) => (
          <TabsTrigger
            key={index}
            value={`${baseId}-${index}`}
            variant="pill"
            className="genui-tab-trigger"
          >
            {propString(panel.props, 'label', propString(panel.props, 'title', t('renderer.defaultTab', { index: index + 1 })))}
          </TabsTrigger>
        ))}
      </TabsList>
      {panels.map((panel, index) => (
        <TabsContent key={index} value={`${baseId}-${index}`} className="genui-tab-panel flex flex-col gap-3">
          <GenUINode node={panel} depth={depth + 1} surface={surface} />
        </TabsContent>
      ))}
    </Tabs>
  );
}

/** `walkthrough` reuses child panels as locally navigated teaching steps. */
function GenUIWalkthroughNode({ node, depth, surface }: RenderNodeProps) {
  const { t } = useTranslation('genui');
  const panels = node.children ?? [];
  if (!panels.length) return <GenUIFallback message={t('renderer.emptyTabs')} />;
  const labels = panels.map((panel, index) =>
    propString(panel.props, 'label', `${t('walkthrough.aria')} ${index + 1}`),
  );
  const rendered = panels.map((panel, index) => (
    <GenUINode key={index} node={panel} depth={depth + 1} surface={surface} />
  ));
  return <GenUIWalkthrough props={node.props} labels={labels} panels={rendered} />;
}

export interface GenUIRendererProps {
  spec: GenUISpec;
  className?: string;
  /** Active layout; defaults to `chat` for callers outside the transcript. */
  surface?: GenUISurface;
}

/** Renders a sanitized generative UI spec using only whitelisted primitives. */
export function GenUIRenderer({ spec, className, surface = 'chat' }: GenUIRendererProps) {
  return (
    <div
      data-genui-surface={surface}
      className={cn(
        'genui-root genui-stagger flex min-w-0 flex-col text-[13.5px] leading-relaxed text-foreground',
        className,
      )}
    >
      {spec.components.map((component, index) => (
        <GenUINode key={index} node={component} depth={0} surface={surface} />
      ))}
    </div>
  );
}

/// <reference types="vite/client" />
/** Board-level power gear (rack PDUs, ORv3 power/BBU shelves) and passive gear: no network Config tab or CLI — they get
    the facility panel (dc/DcFacility; data from dc/devicePower deviceFacility, alarms from dc/powerMeter). */
/** Gear with no data-network config surface: passive patch, rack power, facility units (PDUs, power/BBU shelves). */
const noNetCfg=(d:{kind:string;modelKey?:string})=>d.kind==='patch'||d.kind==='power'||hasFacilityPanel(d as Pick<Device,'modelKey'|'kind'>);
import {newDeviceName} from './deviceNames.ts';
import {pickTuckedPanel,type TuckedPanel} from './ui/navOrder.ts';
import {SCENE3D_CONTEXT,SCENE3D_SELECT,type Scene3dTarget} from './motion/scene3dEvents';
import {altKey,isTypingTarget} from './ui/keys';
import {HighlightSettings} from './ui/HighlightSettings';
import {plannedNameOf} from './learn/mission';
import {flushSync} from 'react-dom';
import {watchStageFlags} from './ui/stageFlags';
import {UiSoundsToggle} from './ui/UiSoundsToggle';
import {ThemeSetting} from './ui/ThemeSetting';
import {isDark,paper,setTheme} from './ui/theme';
import {readableOnDark} from './ui/readableInk';
import {actionPhrase,portAdminPhrase,familyOf,commandsFor} from './cli/intents';
import {syncPowerFeeds,serviceCables,servicePort,servicePorts,serviceTypesFor,serviceTargets,plugService} from './service';
import {CABLE_STYLE,BREAKOUT,breakoutHead,isServiceCable} from './cabling';
import {ChassisViewer} from './ChassisViewer';
import {isReference,references,deviceModelLabel,realPortName,applianceModels,isApplianceModel,type Reference} from './references';
import {Fragment,cloneElement,memo,useCallback,useEffect,useLayoutEffect,useRef,useState,type PointerEvent as ReactPointerEvent,type ReactElement,useMemo,useSyncExternalStore,startTransition} from 'react';
import {createPortal} from 'react-dom';
import {defaultLayout,dockPanel,floatPanel,layoutSig,loadLayout,saveLayout,trayHome,type PanelId,type WorkspaceLayout} from './ui/layout/workspaceLayout';
import {PanelGrip,ResizeHandles,SnapOverlay,type LayoutApi} from './ui/layout/PanelChrome';
import './ui/layout/workspace.css';
import {letterbox,liveTransform,panBy,sameCam,wheelIntent,zoomAt,tierOf as zoomTier,scaleBucket,setGestureActive,gestureActive,type Cam,type Box} from './motion/mapCamera';
import type {ReactNode} from 'react';
import './builder.css';
import './physical-hardware.css';
import './builder-workflow.css';
import {portProfile,type Hop} from './switching';
import {RackScene,NetworkScene} from './RackScene';
import {applyRackDrop} from './rackManipulation.ts';
import {HoverTools,LiveManageDrawer,type HoverAnchor,type PastePreset} from './LiveManage.tsx';
import {deleteDevice} from './manage';
import {deviceOnline,hardwareCoach,linkDetail,seatedPhrase} from './hardware';
import {placeOnStack,reorderInStack,stackAboveInRack,stackChain,stackRoot,stackTier,unstackDevice} from './stacking';
import {blank,starter,trunkStarter,opticsStarter,stackStarter,catalog,deviceUnits,key,make,medium,at,ports,carrier,path,cableLabel,endpointConnectorText,cableTypeProblem,cableTypesForPair,CABLE_TYPES,mountIssue,parseBoard,MIN_X,MAX_X,MIN_Y,MAX_Y,type Board,type Device,type Kind,type Cable,type CableType,type Endpoint,ZERO_U_MODELS} from './board';
import {ConfigurePanel,WiringPanel,endpointLabel} from './BuilderWorkflow';
import {Faceplate,faceplatePort,jackFor,panelSpec,farShape,FarCloud} from './Faceplate';
import {rackFaceW,rackUnitH,rackRuns,faceJack,portHitBox,panelFace} from './panels';
import type {Rack as BoardRack} from './board';
import {rackLabel,mountNote,serializeBoard,MAX_DEVICES,portMedium} from './board';
import {rackLayout} from './dc/placement';
import {portDisplayName} from './portNames';
import {rackPower,rackThermal,mountWarning} from './power';
import {cableAt,cableLegend,nextPracticeConfig,nextPracticeLink,noEnd,practiceEndpoints,sameEndpoint,wiringPractice} from './builderGuide';
import {GuidePanel,DeviceSummary,SetupChecklist,CableGlyph,trayItems,CommandBlock} from './LiveGuideUI';
import {acceptsCable,forgetChanged,plugCable,liveSuggestion,deviceCommands,type GuideAction,type GuideCommands} from './liveGuide';
import {PortTip} from './PortDetail';
import {PinnedPortCards,PortCardTip,type PortAction} from './ui/portview/PortCard';
import {CableCard} from './ui/portview/CableCard';
import {useCable3dMode,setCable3dMode,CABLE3D_MODES} from './cable3d';
import {applyCableAction,reconnectCarriedCable,mpoLine,breakoutLine,type CableAction} from './cableView';
import {diagramLinkCableId,findMagneticPort,pickAutoPortForDevice,pickDropPortForCable,pickPullOutEnd,toggleCableSelection,type MagneticPortCandidate} from './cableOps';
import {CommandPalette,ShortcutsHelp,type PaletteItem} from './CommandPalette';
import {DeviceTray,ToolRail,TRAY_CATEGORIES,type ToolMode} from './ui/DeviceTray';
import {MenuBar,ContextMenu,type Menu,type MenuItem} from './ui/Menus';
import {ExplainPanel} from './ui/ExplainPanel';
import {nudgeDeviceUnit,placeOnRackWithAutoShelf,unrackDevice} from './rackManipulation';
import {roleStyle,ROLE_STYLE,deviceRole,type Role} from './roles';
import {cableColor,cableLegendItems,vlanColor,type CableColorMode} from './cableColors';
import {portStat as portStatFn} from './portTelemetry';
import {PlannerPanel,type AssistantTab} from './ui/PlannerPanel';
import {AnatomyPanel} from './ui/AnatomyPanel';
import {useBoardForRender} from './hardware';
import {DatasheetPanel} from './ui/DatasheetPanel';
import {DcFloor} from './dc/DcFloor';
import PathInspector from './path/PathInspector';
import {buildGuideHowTo,isVerifyStep,runVerify,withTyping,runGuideCheck} from './ui/buildGuideHowTo';
import {hostOs,hostPrompt,runHostCommand} from './hostShell.ts';
import {configurableByCli} from './planner/guide';
import type {CliSession} from './cli/ios';
import {AiJobPanel} from './ui/AiJobPanel';
import {FailureLab} from './ui/FailureLab';
import {UnifiController} from './ui/UnifiController';
import {CanvasScrollbars} from './ui/CanvasScrollbars';
import {isUnifi,gatewayOf as unifiGatewayOf} from './cli/unifi';
import {CareerPath,LevelCompleteCard} from './ui/CareerPath';
import {completionCard,levelTray,type CompletionCard} from './learn/career';
import {CareerQuiz} from './ui/CareerQuiz';
import {CAREER_LEVELS,levelStatus,recordLevel,startLevel,completionNotice,startDrill,levelQuiz,nextLevel as nextLevelOf,type CareerProgress,type CareerLevelId} from './learn/career';
import {planNetwork,defaultRequest,planScenario,scenarioInfo,type ScenarioId} from './planner/index';
import {HowToLibrary} from './ui/HowToLibrary';
import {buildHowTo,type HowToVendor} from './learn/howtos';
import {dcHowTo} from './learn/dcGuide';
import {toBuildSteps,type HowTo} from './learn/howto';
import {GuidePanel2} from './ui/GuidePanel2';
import {impairActive,impairLabel} from './ui/ImpairControl';
import type {LinkImpair} from './net/types';
import {designPackage} from './dc/package';
import {DiagramView,diagramClientPoint} from './diagram/DiagramView';
import {Academy,forgetTicket} from './ui/Academy';
import {emptyAcademy,levelOf,dueDrills,nextTicket,BADGES,LEVELS,type AcademyProgress} from './learn/academy';
import {emitCommand,onCommand} from './ui/commandBus.ts';
import {KIND_OF} from './ui/BottomDock';
import {openDesktopApp,syncHostPromptUI} from './ui/DesktopTab.tsx';
import {worldReturn} from './world/zoom';
import {CheckPanel,type CheckHost} from './ui/check/CheckPanel';
import {clearHighlight as clearRing,showTarget,ringElement} from './ui/highlight';
import {withViewTransition} from './motion/viewTransition';
import {consumeLearnScreen,subscribeLearnScreen,type LearnScreenTarget} from './motion/navTarget';
import {DrillStudio} from './ui/DrillStudio';
import type {DrillDeckId,DrillLabLink} from './learn/drills.ts';
import {requestExamTrack} from './learn/examContext.ts';
import {globalLearningPaletteItems} from './search.ts';
import {AskCoach} from './ui/AskCoach';
import {BootcampLobby} from './ui/BootcampLobby.tsx';
import {BootcampPanel} from './ui/BootcampPanel.tsx';
import {LiveImportDialog} from './ui/LiveImportDialog.tsx';
import {bootcampJumpTo} from './bootcamp/engine.ts';
import {bootcampTrack} from './bootcamp/tracks.ts';
import type {BootcampTrackId} from './bootcamp/types.ts';
import {ExamQuickCard} from './ui/ExamQuickCard';
import {ALL_BUILD_TIERS,type BuildTierId,type CoachAction} from './learn/askCoach';
import type {CcnaLabItem} from './learn/ccna';
import {useOnboarding,menuShown,trayAllowed,setTier,restartFirstRun,setLadderFolded,clearPending,syncTier,LEVEL_OF,type FirstRunCtx} from './ui/onboarding/onboarding';
import {FirstRunCoach,NextStepPill} from './ui/onboarding/FirstRun';
import {DAY_ONE,dayOneHowTo,dayOneSessionOnProjectOpen,ladderDone,markLearn,guideCompletion,type LadderItem,type LearnProgress} from './learn/dayOne';
import {labBoard} from './learn/protocolLab';
import {whyForDevice,whyForPort} from './learn/why';
import {LearnPath,WhyChips,GuideCompleteCard} from './ui/LearnPath';
import {ProtocolLab} from './ui/ProtocolLab';
import {DialogShell} from './ui/DialogShell';
import {ProjectsDialog} from './ui/ProjectsDialog';
import {FeedbackDialog} from './ui/FeedbackDialog';
import {consumeOpenProject,downloadProjectFile,getRecentProject,loadProjectBoard,parseProjectFile,saveRecentProject,setActiveProject,subscribeOpenProject,useRecentProjects,type OpenProjectRequest} from './ui/projects';
import {renderDiagramSvg} from './diagram/export';
import {serializeBoardForHumans} from './export';
import {zip as zipFiles} from './export/files';
import type {HighlightHosts} from './ui/highlight';
import type {DcFocus} from './dc/placement';
import {addDcSite} from './dc/model';
import {levelStartSummary,guideVerified,type BuildStep} from './planner/guide';
import {learnerWifi} from './net/wifiClient';
import './path/path.css';
import WorldView from './world/WorldView';
import {WorldCrumb,SiteFrames} from './world/WorldCrumb';
import './world/world.css';
import {devicesIn,importAsSiteDetailed,assignToSite} from './world/sites';
import {moveDeviceToSite} from './world/grouping';
import {assignDeviceByDrop,computeSiteFrames,siteFrameAtPoint,type SiteFrameGeom} from './world/siteFrames';
import {siteWarnings} from './world/infra';
import {DcHall3D} from './dc/DcHall3D';
import './dc/dc.css';
import {SPECS} from './specs/data';
import {BulkPortPanel} from './ui/BulkPortPanel';
import {NextStepCard} from './ui/NextStepCard';
import {capacityReport,type CapacityReport} from './capacity';
/** a capacity limit's action from the worker report carries no function: re-derive it on this thread at click time */
const applyCap=(b:Board,l:{title:string;device?:string;action?:unknown}):Board=>{const a=l.action as {apply?:(x:Board)=>Board}|undefined;if(a?.apply)return a.apply(b);const loc=capacityReport(b).limits.find(x=>x.title===l.title&&x.device===l.device)?.action;return loc?.apply?loc.apply(b):b;};
import {springElement,SPRING,reducedMotion as motionReduced,monitorFrames,animate,ease as motionEase,springCss,type Tween} from './motion/index';
import {cableMech,negotiationMs,heldCablePath} from './motion/cable';
import {ConnectorHead} from './ui/dnd/ConnectorHead';
import {LinkFxLayer,LINK_FX_WINDOW_MS,type LinkFxItem,type UnplugItem} from './ui/dnd/LinkFx';
import {procedureFor,procedureById,resolveStepTarget,checkStep,STEP_TARGETS} from './learn/procedures';
import {recordWalkthrough} from './learn/career';
import {BUILTIN as WALK_BUILTIN,resolveTarget,resetWalkPins,type WalkStepMeta,type WalkTarget} from './ui/dnd/walkthrough';
import {WalkCard} from './ui/dnd/WalkCard';
import {CableOrder} from './ui/dnd/CableOrder';
import {ProcedureLibrary} from './ui/ProcedureLibrary';
import {cableEndLabels} from './cabling';
import {isShelf,placeOnShelf,shelfUnitsFor} from './board';
import {Presence} from './motion/Presence';
import {OpticsTray,OpticGlyph,type TrayOptic} from './ui/dnd/OpticsTray';
import {modulesForKind,vendorCheck,type Brand as OpticBrand} from './opticsCatalog';
import {isQsfpOptic,QSFP_OPTICS,opticSpec} from './optics';
import {physicalPortForSlot} from './physicalPorts';
import {moduleSwapSteps} from './anatomy';
import {createStore,StoreView} from './motion/store';
import type {SwapPose as Scene3dPose} from './chassis';
import {traceRun} from './ui/dnd/trace';
import {TraceCard} from './ui/dnd/TraceCard';
import {cableLength as runLength,lengthLabel as runLengthLabel} from './path/lengths';
import {Carry3D} from './ui/dnd/Carry3D';
import {FacilityPanel} from './dc/DcFacility';
import {hasFacilityPanel} from './dc/devicePower';
import {ViewCube} from './motion/ViewCube';
import {rigs} from './motion/camera';
import type {AnalysisSnapshot} from './net/idle';
import {createEngineClient,type DevicePortStates} from './net/worker/browser';
import {runLiveCli,consoleStartCli,currentConfig} from './manage';
import {saveStartup} from './cli/startup';
import {pushReceived} from './ui/syslogStore';
import {INSTRUMENTS} from './ui/instruments';
import {PT_FILES_SETTING} from './interop/menu';
import {hostAddressOf} from './net/engine';
import {isRouterDev} from './net/topology';
import {deviceByIp} from './cli/remote';
import {cliKindOf,showTab,closeTab,pruneTabs,clickOpensCli,savedDock,dockStartHeight,readCliPlace,writeCliPlace,readCliClick,writeCliClick,type CliPlace,type CliTab} from './ui/cliDock.ts';
import {CliTabs,HostCli} from './ui/CliDock.tsx';
import {BottomDock,ModeRibbon,EventLog,PduTable,ComplexPduDialog,DockConsole,CheckResults,classifyLog,type DockTab,type NetEvent,type ComplexSpec,type Scenario} from './ui/BottomDock';
import {dismissFor,nextExerciseLive,restoredDock,frontFor,type SwitchKind,type ToolOverlay,type FrontPanel,type DockMode} from './ui/contextSwitch.ts';
import {runChecks} from './planner/guide';
import {ActivityPanel} from './ui/ActivityPanel';
import {checkActivity} from './learn/activity';
import type {BoardNote} from './board';
import type {GuideView} from './liveGuide';
import {isPdu} from './service';
import {linkStateOf} from './net/topology';
import {SwapBench,type SwapJob} from './ui/dnd/SwapBench';
import {psuShow} from './planner/commission.ts';
import {swapPlan} from './poses';
import {psuBays as psuBaysOf,fanBays as fanBaysOf,psuCapacity,opticsForPort,portOptic} from './hardware';
import {specFor} from './specs/index';
import {TEAM_LIFT_KG} from './specs/physical';
import {CoachMark,COACH_TEXT,coachSeen,markCoach,type CoachKind} from './ui/dnd/CoachMark';
import {TeachingToast} from './ui/TeachingToast';
import {WorkLinksOverlay,LinkChip,setHotLink} from './ui/WorkLinks.tsx';
import {workLinks} from './ui/workLinks.ts';
import {PortChooser} from './ui/PortChooser.tsx';
import {portChoices} from './cablePortChoices.ts';
import {endLight,LIGHT_LEGEND} from './net/linkLights.ts';
import {Tour} from './ui/Tour';
import {explainChange,type TeachingCard} from './learn/moments';
import {levelPolicy,shouldQuiz} from './learn/levels';
import {nextBestActions,type Advice} from './net/advisor';
import {WelcomeBack,loadUi,saveUi,type UiMemory} from './ui/WelcomeBack';
import {recommend} from './exercises/skills';
import {ConfigDiffDialog,unsavedCount} from './ui/ConfigDiffDialog';
import {cliAccess} from './manage';
import {HistoryPanel,type HistEntry} from './ui/HistoryPanel';
import {deviceComponents,type Component} from './anatomy';
import {OsiLens} from './ui/OsiLens';
import {ExportDialog} from './ui/ExportDialog';
import {loadProgress,saveProgress} from './ui/SkillsTab';
import {recordExerciseProgress,type Progress} from './exercises/skills';
import {diagnose} from './net/doctor';
import {autoLink,cablesForPort} from './liveGuide';
import {cageOf,fitNeed,isCableEnd,manualPlug,moduleName,handWaiting,needText,restoreHand,seatedModule,settleHand} from './fitting';

import {getFitMode} from './fitMode';
import {withPanelModes} from './net/optlink';
import {FitModeSwitch,useFitMode} from './ui/optics/FitModeSwitch';
import {ModulePicker,type PickerRequest} from './ui/optics/ModulePicker';
import {ModuleTray} from './ui/optics/ModuleTray';
import {ModeSwitch,PduList,SimPanel,PDU_COLOR,type PduRecord} from './ui/SimPanel';
import {ConfigTab,isHost} from './ui/ConfigTab';
import {DesktopTab} from './ui/DesktopTab';
import {InspectPanel} from './ui/InspectPanel';
import {createRuntime,hostCommand} from './ui/runtime';
import {LAB_PRESETS} from './labs';
import {LabGuide,loadExerciseState,saveExerciseState,findExercise as findEx,type ExerciseState} from './ui/LabGuide';
import type {Exercise,ExerciseTask} from './exercises/types';
import {EXERCISES,EXERCISE_FLOWS} from './exercises/index.ts';
import {TrafficPanel,setTrafficSnapshot,utilColor,fmtMbps} from './ui/TrafficPanel';
import {type Flow,type TrafficResult} from './net/traffic';
const FLOWS_KEY='network-atlas-flows-v1';
const loadFlows=():Flow[]=>{try{const v=JSON.parse(localStorage.getItem(FLOWS_KEY)||'[]');return Array.isArray(v)?v.filter(f=>f&&typeof f.id==='string'&&typeof f.src==='string'&&typeof f.dst==='string'&&Number.isFinite(f.rateMbps)).slice(0,80):[];}catch{return [];}};
import type {NetConfig,SimEvent} from './net/types';
type MapNote=BoardNote;
const NOTES_KEY='network-atlas-notes-v1';
const loadNotes=():MapNote[]=>{try{const v=JSON.parse(localStorage.getItem(NOTES_KEY)||'[]');return Array.isArray(v)?v.filter(n=>n&&typeof n.id==='string'&&Number.isFinite(n.x)&&Number.isFinite(n.y)&&typeof n.text==='string').slice(0,200):[];}catch{return [];}};
import {DeviceCard,PortCard,PanelPreview,libraryGroups,libraryItems,type LibraryItem,type MapFocus} from './MapCards';
import {ExplainLayer,requestExplain} from './ui/ExplainLayer';
import {MissionGuide} from './ui/MissionGuide';
import {AskBox,PlacePanel} from './ui/PlacePanel';
import {BulkAddDialog} from './ui/BulkAddDialog';
import {startPlace} from './places/build.ts';
import {stageUnconfigured} from './places/handsOn.ts';
import {PLACES,place as placeSpec} from './places/specs';
import type {PlaceId} from './places/types';
import {freeCopper} from './places/bulk';
import {tour,registerTourHost} from './world/tour';
import {planWorkspaceArrival,syncRackArrivals,labelSlideLeftMax,type WorkspaceArrival,type WorldTarget} from './world/handoff.ts';
import type {GuideTarget} from './learn/howto';
import {missions as missionCatalog,MISSIONS,logMistake} from './learn/mission';
import {HOWTO_VARIANTS} from './learn/howtos';
/* v48 QA P1-1: the catalogue plans every mission's network (≈2.3 s) — it is static, so build it once, lazily */
let missionCache:ReturnType<typeof missionCatalog>|null=null;void missionCatalog;
/* the palette and the vendor picker need only titles, level, minutes and vendors — read them from the static catalogue, never plan */
type MissionLite={id:string;title:string;difficulty:string;minutes:number;milestones?:number;vendors:{id:string;label:string}[]};
let missionLite:MissionLite[]|null=null;
const missionList=():MissionLite[]=>{if(missionCache)return missionCache as unknown as MissionLite[];if(missionLite)return missionLite;
 try{return missionLite=MISSIONS.map(m=>({id:m.id,title:m.title,difficulty:String(m.level),minutes:m.minutes,vendors:(HOWTO_VARIANTS[m.scenario as keyof typeof HOWTO_VARIANTS]??[{vendor:'cisco',label:'Cisco'}]).map(v=>({id:v.vendor,label:v.label}))}));}catch{return [];}};
import {howToCards} from './learn/howtos';
import {quickCommands} from './cli/complete';
import {flavorOf as cliFlavorOf} from './cli/common';
import {handbook as studioHandbook} from './ui/studio/studioData';
const handbookCards=()=>{try{return studioHandbook.cards();}catch{return [];}};
import {HandbookPanel} from './ui/studio/HandbookPanel';
import {ProTip} from './ui/studio/ProTip';
import {examItemsForExercise,requestExamFocus} from './learn/examContext.ts';
import {consumeStudioOpen,rememberBuilder,resumeBuilder,readGuideSession,clearGuideSession} from './ui/builderSession.ts';
import {PlansView} from './plans/PlansView.tsx';
import {boardGeneration,readCliState,readHostPrompt,resetBoardSurfaceState,writeHostPrompt} from './ui/surfaceState.ts';
import {clearRecentWork,pruneWork,rememberWork,type WorkTarget} from './ui/recentWork.ts';
import {takeRun,takeLink,newProject,type StudioOpen,type StudioRun,type HandbookLinkReq} from './ui/studio/bridge'; // v43: last — it pulls in ledMeaning, whose imports must not run before the CLI registry
import {workspaceLoadError,recoveryToTry} from './ui/workspaceLoad.ts'; // v55: silence sandboxed-iframe fresh-load storage warning (only warn when stored bytes failed)
import './ui/system.css'; // v44: the one UI system — layered last
import './ui/apple.css'; // v46: calm hierarchy, materials, springs (after system.css)

type Step='device'|'configure'|'stack'|'cables'|'test'|'inspect'|'guide';
const workflow=[['device','Add'],['cables','Connect'],['configure','Configure'],['test','Verify']] as const;
const options=(devices:Device[])=>devices.map(x=><option key={x.id} value={x.id}>{x.name}</option>);
const cableTitle=(c:Cable)=>c.type?cableLabel(c):`Legacy ${c.media} link`;

const STORE='network-atlas-builder-v1';let loadError='';
/** Never silently drop a saved workspace: keep the raw copy and say why it could not load. Silences the harmless sandboxed-iframe fresh-load case (no stored bytes, storage blocked) — see src/ui/workspaceLoad.ts. */
function read(){let s:string|null=null;
 try{const r=recoveryToTry(localStorage.getItem(STORE),localStorage.getItem(STORE+'-recovery'));if(r){const b=parseBoard(r);localStorage.setItem(STORE,serializeBoard(b));localStorage.removeItem(STORE+'-recovery');loadError='Your earlier workspace opens again and has been restored.';return b;}}catch{/* still refused, or storage blocked: carry on with the normal load */}
 try{s=localStorage.getItem(STORE);return s?parseBoard(s):blank();}catch(e){if(s){try{localStorage.setItem(STORE+'-recovery',s);}catch{/* full */}}loadError=workspaceLoadError(s,e);return blank();}}

/** Typical front-to-rear 4-post rail span in a 1,200 mm deep 19-inch cabinet (racks carry no depth of their own yet). */
const RAIL_SPAN_MM=1000;
/** Device depth against the rack's rails: refuse when deeper than the rail span max (or cabinet depth − 150 mm when the
    span is unknown); with no rack depth data at all, warn against a typical 1,000 mm span instead of guessing a refusal. */
function depthFit(dev:Device,r:BoardRack):{refuse:string;warn:string}{
 const sp=specFor(dev),d=sp?.dimensionsMm?.d;if(!d||r.standard==='orv3')return {refuse:'',warn:''};
 const max=r.railSpanMm?.max??(r.depthMm?r.depthMm-150:undefined);
 if(max!==undefined)return d>max?{refuse:`Doesn't fit: ${d} mm deep, ${r.name} rails ${r.railSpanMm?`adjust ${r.railSpanMm.min}–${r.railSpanMm.max} mm`:`reach ~${max} mm (cabinet ${r.depthMm} mm − 150 mm)`}.`,warn:''}:{refuse:'',warn:''};
 return d>RAIL_SPAN_MM?{refuse:'',warn:`${dev.name} is ${d} mm deep — more than the ~${RAIL_SPAN_MM} mm rail span of a typical 1,200 mm cabinet (this rack has no depth data); confirm cabinet depth and rail kit (${sp?.rails??'see datasheet'}).`}:{refuse:'',warn:''};
}
/** Only real SFP/QSFP/OSFP cages take a transceiver (not RJ-45, stack or service ports). */
const isCagePort=(d:Device,p:string)=>/^(SFP|QSFP|OSFP)/.test(physicalPortForSlot(d,p)?.connector??'');
/** Orderable part number for an optic in a given cage (Cisco-style SKUs for SFP, MSA names for QSFP families). */
function trayPart(k:string,conn:string):string{
 if(isQsfpOptic(k)){const q=QSFP_OPTICS[k];return `${q.cls}-${q.rate}G-${k.replace(/-\d+$/,'')}`;}
 const r=conn==='SFP28'?25:conn==='SFP'?1:10;
 const T:Record<string,string>={SR:r===1?'GLC-SX-MMD':r===25?'SFP-25G-SR-S':'SFP-10G-SR',LR:r===1?'GLC-LH-SMD':r===25?'SFP-25G-LR-S':'SFP-10G-LR',LX:'GLC-LH-SMD',ZX:'GLC-ZX-SMD',T1G:'GLC-TE',T10G:'SFP-10G-T-X',DAC:r===25?'SFP-H25G-CU1M':'SFP-H10GB-CU1M',ER:'SFP-10G-ER',ZR:'SFP-10G-ZR'};
 return T[k]??k;
}
/** Hostname the way real sites name gear: model code + index ("C9300-1", "R760-2", "UCG-Max-1"); kind name as fallback. */
/** 2D map cable path between two port points (sag grows with the span; i staggers parallel runs). Shared by the
 cable layer and the transform-only drag, so a dragged device's cables follow it without a React render. */
function netRoute(x1:number,y1:number,x2:number,y2:number,i:number){const sag=46+Math.min(140,Math.abs(x2-x1)*.18+Math.abs(y2-y1)*.12)+6*(i%3);return `M${x1} ${y1} C ${x1} ${y1+sag}, ${x2} ${y2+sag}, ${x2} ${y2}`;}
/** Latest state/functions device & port handlers read at event time (see the device element cache in Builder). */
type LiveDeps={connecting:boolean;view:'network'|'dc';multi:string[];pick:string;toolMode:ToolMode;cam2d:{x:number;y:number;zoom:number};board:Board;pendingCable:{type:CableType;from:Endpoint|null;original?:Cable}|null;autoCable:Endpoint|null|undefined;
 showChassis:(id:string,explode?:number)=>void;typeInCli:(id:string)=>boolean;toolTap:(id:string)=>boolean;selectOnCanvas:(id:string)=>void;shift:(id:string,x:number,y:number)=>void;removeById:(id:string)=>void;
 point:(e:ReactPointerEvent<SVGElement>)=>{x:number;y:number};onCtx:(e:React.MouseEvent,c:{kind:'device'|'port'|'cable'|'canvas';id?:string;port?:string;pt?:{x:number;y:number}})=>void;anchorFromDom:(id:string,el:Element)=>void;portTap:(e:Endpoint)=>void;seatHeld:(kind:string,id:string,port?:string)=>void;cablePortClick:(e:Endpoint)=>void;routeDragStart:(ev:React.PointerEvent,id:string)=>void;cordCarry:(ev:React.PointerEvent,el:Element)=>void;mapCableDrag:(ev:React.PointerEvent,id:string)=>void;openLink:(id:string,opts?:{shift?:boolean;openPanel?:boolean})=>void};
/** v32 perf: a faceplate's drawing depends on the device and on the board's *logic* (cables, configs, power), never on
 where devices sit on the map. `logic` is a version number that only moves when something other than x/y changed, so
 moving, aligning or tidying devices re-renders nothing but transforms. */
type MapFaceProps={board:Board;device:Device;lod:number;side?:'front'|'rear';selected:boolean;logic:number;ports?:DevicePortStates};
const sameButPosition=(a:Device,b:Device)=>{if(a===b)return true;for(const k in a){if(k==='x'||k==='y')continue;if((a as Record<string,unknown>)[k]!==(b as Record<string,unknown>)[k])return false;}for(const k in b){if(!(k in a))return false;}return true;};
const psIds=new WeakMap<object,number>();let psSeq=0;
/** identity token for a device's port-state object (the device element cache rebuilds only when its ports changed) */
const psTok=(o?:object)=>{if(!o)return 0;let n=psIds.get(o);if(!n){n=++psSeq;psIds.set(o,n);}return n;};
const MapFace=memo(function MapFace({board,device,lod,side,selected,ports}:MapFaceProps){return <Faceplate board={board} device={device} lod={lod} side={side} selected={selected} ports={ports}/>;},
 (a,b)=>a.ports===b.ports&&a.logic===b.logic&&a.lod===b.lod&&a.side===b.side&&a.selected===b.selected&&sameButPosition(a.device,b.device));
/** v32 perf: far level of detail. When the whole map is in view (a jack is a pixel or two), each device is drawn as
 its real chassis outline in its body/bezel colours with every jack as one merged path per state (linked / free) —
 ~4 SVG nodes instead of ~100, so a 250-device board paints in a few ms. Zooming in brings the full faceplate back. */
const FarFace=memo(function FarFace({device,linked,side}:{device:Device;linked:string;side?:'front'|'rear'}){
 const s=panelSpec(device);let up='',free='';
 for(const p of ports(device)){const j=faceJack(device,p,side);if(!j)continue;const seg=`M${j.x.toFixed(1)} ${j.y.toFixed(1)}h${j.w.toFixed(1)}v${j.h.toFixed(1)}h${(-j.w).toFixed(1)}z`;if(linked.includes('|'+p+'|'))up+=seg;else free+=seg;}
 const fs=farShape(device);if(fs.cloud)return <FarCloud device={device}/>;
 // laptops keep their silhouette at map zoom (open lid with a screen, keyboard deck) instead of a blank grey box (QA37 HW-6)
 if(s.shape==='laptop'){const w=s.w,h=s.h,x0=-w/2,y0=-h/2,lid=h*.7;
  return <g className="far-face far-laptop"><rect x={x0+w*.06} y={y0} width={w*.88} height={lid} rx={5} fill={s.bezel} stroke={s.ink} strokeWidth="1"/><rect x={x0+w*.11} y={y0+h*.06} width={w*.78} height={lid-h*.12} rx={2} fill="#1e3a5f"/><rect x={x0} y={y0+lid} width={w} height={h-lid} rx={4} fill={s.body} stroke={s.bezel} strokeWidth="1.2"/><rect x={x0+w*.4} y={y0+lid+(h-lid)*.35} width={w*.2} height={(h-lid)*.3} rx={2} fill={s.bezel}/>{up&&<path d={up} fill="#35b27a"/>}</g>;}
 return <g className="far-face"><rect x={-s.w/2} y={-s.h/2} width={s.w} height={s.h} rx={fs.rx} fill={s.body} stroke={s.bezel} strokeWidth="1.2"/>{free&&<path d={free} fill="#161d21"/>}{up&&<path d={up} fill="#35b27a"/>}</g>;
});
/** Version that ignores pure position changes (see MapFace). */
function useLogicVersion(b:Board):number{
 const ref=useRef<{b:Board;v:number}>({b,v:0});const prev=ref.current.b;
 if(prev!==b){const same=prev.cables===b.cables&&prev.racks===b.racks&&prev.devices.length===b.devices.length&&prev.devices.every((d,i)=>sameButPosition(d,b.devices[i]))&&Object.keys(b).every(k=>k==='devices'||(prev as Record<string,unknown>)[k]===(b as Record<string,unknown>)[k]);
  ref.current={b,v:same?ref.current.v:ref.current.v+1};}
 return ref.current.v;
}
/** Starter boards were laid out for the old 100-px schematic boxes; with true-scale faceplates their devices overlap
 (e.g. the trunk lab's server covered switch 4's Fo1). Push devices in the same row apart so no two faceplates touch. */
function unoverlap(b:Board):Board{
 const ds=b.devices.filter(d=>!d.stackOn).map(d=>({d,w:panelSpec(d).w,h:panelSpec(d).h}));
 const rows:typeof ds[]=[];for(const it of [...ds].sort((a,c)=>a.d.y-c.d.y)){const r=rows.find(r=>Math.abs(r[0].d.y-it.d.y)<(r[0].h+it.h)/2+24);if(r)r.push(it);else rows.push([it]);}
 for(const r of rows){r.sort((a,c)=>a.d.x-c.d.x);for(let i=1;i<r.length;i++){const min=r[i-1].d.x+r[i-1].w/2+r[i].w/2+48;if(r[i].d.x<min)r[i].d.x=Math.round(min);}}
 return b;
}
/** A throwaway Device for a library item (ghost faceplate, live rack-fit checks); never added to the board. */
function libDevice(item:LibraryItem):Device{return {...make(item.kind,0),name:item.label,...(item.model.startsWith('reference:')?{reference:item.model.slice(10) as Reference,modelKey:undefined}:{modelKey:item.model as Device['modelKey']})};}
/** The cable a port-to-port drag is carrying, by the source jack (exact type is chosen on drop). */
function wireType(d:Device,p:string):CableType{const pm=portMedium(d,p);if(pm==='copper')return 'cat6-ethernet';const c=endpointConnectorText(d,p);return /QSFP/i.test(c)?'qsfp28-dac':'om4-lc-lc';}
/** v41 (QA P2-11): the rear-view hint names gear whose network or service ports are on the rear (servers, PA-3220 HA, …). */
function rearViewNote(b:Board):string{const rear=b.devices.filter(d=>d.rack&&(d.kind==='server'||panelSpec(d,{side:'rear'}).jacks.some(j=>j.slot&&j.slot!=='Mgmt0')));
 const names=rear.slice(0,3).map(d=>d.name).join(', ');return rear.length?`Rear view: PSUs, fans and airflow — and the rear ports of ${names}${rear.length>3?` and ${rear.length-3} more`:''} (NICs and BMC). Switch data ports are on the front.`:'Rear view: PSUs, fans and airflow. Data ports and cables are on the front.';}
/** v44: messages of edits that remove something — they all get the Undo button */
const DESTRUCTIVE=/^(removed|deleted|cleared|reset|erased|wiped|unplugged|disconnected)\b|\b(removed|deleted|cleared)\b|:\s*no (?!shut)\S|:\s*(erase|delete|clear|write erase)\b/i; // incl. config-pane removals ("SW1: no vlan 20") — never "no shutdown"
/** v48: user-space samples of each drawn cable route (re-sampled only when its shape changes) */
const routeSamples=new WeakMap<SVGPathElement,{d:string;u:number[]}>();
/** the suggestion shown on a big board before its first idle computation lands (an empty board's) */
const blankBoardRef={current:blank()};
const unsavedMemo=new WeakMap<Device,number>();
import type {Panel as LearnPanel} from './motion/workspaceHistory.ts';
/** a cable's colour on the dark map: the same colour, lighter only when it would not be seen (black power cords, dark blue copper) */
const cableDark=new Map<string,string>(),cableOnDark=(hex:string)=>{let v=cableDark.get(hex);if(v===undefined){v=readableOnDark(hex,'#36444c',2.4);cableDark.set(hex,v);}return v;};
export function Builder({view:viewProp,onNavigate,career,panel,onPanel,workRequest,onWorkHandled}:{view:'network'|'dc'|'world'|'plans';career?:boolean;panel?:LearnPanel;onPanel?:(p:LearnPanel|null)=>void;onNavigate?:(p:'network'|'datacenter'|'world'|'plans'|'studio'|'exams'|'arcade'|'optics'|'visuals'|'career'|'exercises')=>void;workRequest?:WorkTarget|null;onWorkHandled?:(t:WorkTarget)=>void}){
 /* Plans shares the World host: a full-canvas workspace on the same board, with no 2D/3D map selection */
 const plansMode=viewProp==='plans',worldMode=viewProp==='world'||plansMode,view:'network'|'dc'=worldMode?'network':viewProp as 'network'|'dc';
 // Seed the first render only. An explicit project, Studio or exercise request can then
 // replace the resumed board normally (including its ordinary Restore/Undo entry).
 const [resume]=useState(()=>resumeBuilder(viewProp));
 const [tools,setTools]=useState(resume?.tools??false),[chosenCable,setChosenCable]=useState(resume?.chosenCable??''),[board,setBoard]=useState(()=>resume?.board??read()),[undoBoard,setUndoBoard]=useState<Board|null>(resume?.undoBoard??null),[pick,setPick]=useState(resume?.pick??''),[kind,setKind]=useState<Kind>('switch'),[modelChoice,setModelChoice]=useState('c9300-48p'),[tool,setTool]=useState<Step>(resume?.tool??'device'),[notice,note]=useState(viewProp==='dc'?'Data Center: click a rack or device, or add a rack from the tray (Racks → + Rack).':'Add gear from the tray (drag, or tap on a phone) — or load a lab from Labs ▸ Load lab.'),[saved,setSaved]=useState(resume?.saved??true),[three,setThree]=useState(resume?.three??false),[net3d,setNet3d]=useState(resume?.net3d??false),[chassisOpen,setChassisOpen]=useState(false),[liveOpen,setLiveOpen]=useState(resume?.liveOpen??false),[initialDisassemble,setInitialDisassemble]=useState(0),[hover,setHoverRaw]=useState<HoverAnchor|null>(null),[quickTools,setQuickTools]=useState(false),[stageWidth,setStageWidth]=useState(1100),[cam2d,setCam2d]=useState(resume?.cam2d??{x:0,y:0,zoom:1}),[rackName,setRackName]=useState(''),[height,setHeight]=useState(24),[placement,setPlacement]=useState(''),[unit,setUnit]=useState('1'),[stackTarget,setStackTarget]=useState(''),[file,setFile]=useState<Board|null>(null),[fileMessage,setFileMessage]=useState('');
 const setHover=((v:Parameters<typeof setHoverRaw>[0])=>{if(camLiveOn())return;setHoverRaw(v);}) as typeof setHoverRaw; // v36: no hover commits while the camera layer moves
 useBoardForRender(board);
 const [wireStart,setWireStart]=useState<Endpoint>(noEnd),[wireEnd,setWireEnd]=useState<Endpoint>(noEnd),[preferredCable,setPreferredCable]=useState<CableType>('cat6-ethernet'),[configPort,setConfigPort]=useState(resume?.configPort??''),[traceFrom,setTraceFrom]=useState(''),[traceTo,setTraceTo]=useState(''),[highlight,setHighlight]=useState<string[]>(resume?.highlight??[]),[hops,setHops]=useState<Hop[]>([]),[traceMessage,setTraceMessage]=useState('');
 const [multi,setMulti]=useState<string[]>(resume?.multi??[]),[guides,setGuides]=useState<{x?:number;y?:number}[]>([]),[marquee,setMarquee]=useState<{x0:number;y0:number;x1:number;y1:number;op?:'replace'|'add'|'sub'}|null>(null),[selCables,setSelCables]=useState<string[]>(resume?.selCables??[]),[hoverDev,setHoverDevRaw]=useState(''),[layoutUndo,setLayoutUndo]=useState<Board|null>(null),[dragId,setDragId]=useState('');
 const setHoverDev=((v:Parameters<typeof setHoverDevRaw>[0])=>{if(camLiveOn())return;setHoverDevRaw(v);}) as typeof setHoverDevRaw; // v36: no hover commits while the camera layer moves
 const [boardGen,setBoardGen]=useState(()=>boardGeneration());
 const [pendingCable,setPendingCable]=useState<{type:CableType;from:Endpoint|null;original?:Cable}|null>(null),[cablePt,setCablePt]=useState<{x:number;y:number}|null>(null),[cableGhost,setCableGhost]=useState<{type:CableType;x:number;y:number;snapped?:boolean;snapLabel?:string}|null>(null),[magSnap,setMagSnap]=useState<MagneticPortCandidate|null>(null),[cliQueue,setCliQueue]=useState<{id:number;deviceId:string;lines:string[]}|null>(null),[pastePreset,setPastePreset]=useState<PastePreset|null>(null),[hover3d,setHover3d]=useState<HoverAnchor|null>(null);
 const magSnapRef=useRef<MagneticPortCandidate|null>(null);
 const cableDrag=useRef<{type:CableType;pid:number;sx:number;sy:number;moved:boolean}|null>(null);
 // Drag & motion: first-use coach mark, spring settle target, and a clock tick while link LEDs negotiate.
 const [dndCoach,setDndCoach]=useState<{kind:CoachKind;title:string;body:string;procId?:string}|null>(null),[procOpen,setProcOpen]=useState<{id?:string}|null>(null),[settle,setSettle]=useState(''),[,setFxTick]=useState(0);
 const unplugged=useRef<{c:Cable;t:number}[]>([]),prevCables=useRef<Map<string,Cable>|null>(null);
 const [walk,setWalk]=useState<{procId:string;i:number;deviceId?:string;ticks?:boolean[]}|null>(resume?.walk??null);
 /** Start a hands-on walkthrough of a procedure on the selected device (one guide at a time: it replaces the library and coach). */
 function startWalk(procId:string){dismissToolboxes('guide');resetWalkPins();setProcOpen(null);setDndCoach(null);setCareerOpen(false);setFailOpen(false);const dev=focus?('id' in focus?focus.id:focus.device):pick||board.devices[0]?.id;setWalk({procId,i:0,deviceId:dev});}
 const [why3d,setWhy3d]=useState('');
 const [legendOpen,setLegendOpen]=useState(false);
 // v32 perf: while a device / multi-select is dragged, its live position lives here — the committed board (engine,
 // doctor, live guide, faceplates) is untouched until the drop, so a drag never recomputes the network.
 const [dragPos,setDragPos]=useState<Map<string,{x:number;y:number}>|null>(null),dragPosRef=useRef<Map<string,{x:number;y:number}>|null>(null);
 const logicVersion=useLogicVersion(board);
 const linkedSig=useMemo(()=>{const m=new Map<string,string>();for(const c of board.cables)for(const e of [c.a,c.b])m.set(e.device,(m.get(e.device)??'|')+e.port+'|');return m;},[board.cables]);
 const mapBoard=useMemo(()=>dragPos?{...board,devices:board.devices.map(d=>{const q=dragPos.get(d.id);return q?{...d,x:q.x,y:q.y}:d;})}:board,[board,dragPos]);
 const [,setTbRemeasure]=useState(0),guideWanted=useRef(false),willOpen=useRef<(id:string)=>boolean>(()=>false);
 const undoKind=useRef<'delete'|'replace'>(resume?.undoKind??'delete'),denseHint=useRef(false),selTbW=useRef(0),guideAssist=useRef<{assistedSteps:number;totalSteps:number;verified?:boolean}|undefined>(resume?.guideAssist??undefined),cordActive=useRef(false),refocusToggle=useRef(false),undoAfter=useRef<Board|null>(resume?.undoAfter??null),hoverIntent=useRef(0),portIntent=useRef(0),dragRaf=useRef(0),dragPt=useRef<{cx:number;cy:number}|null>(null),prevLogic=useRef(-1),cabCache=useRef(new Map<string,{c:Cable;a?:Device;b?:Device;cj?:string;aj?:string;bj?:string;lanes:unknown;obs:unknown;k:string;el:ReactNode}>());
 const live=useRef<LiveDeps>(null as unknown as LiveDeps),devCache=useRef(new Map<string,{dev:Device;gk:string;el:ReactNode}>());
 const guideKey=useRef('[]'),guideLayer=useRef<SVGGElement>(null);
 function drawGuides(gs:{x?:number;y?:number}[]){const el=guideLayer.current;if(!el)return;const NS='http://www.w3.org/2000/svg';el.replaceChildren(...gs.map(gd=>{const l=document.createElementNS(NS,'line');l.setAttribute('class','snap-guide');if(gd.x!==undefined){l.setAttribute('x1',String(gd.x));l.setAttribute('x2',String(gd.x));l.setAttribute('y1',String(cam2d.y-50));l.setAttribute('y2',String(cam2d.y+BASE_H/cam2d.zoom+50));}else{l.setAttribute('y1',String(gd.y));l.setAttribute('y2',String(gd.y));l.setAttribute('x1',String(cam2d.x-50));l.setAttribute('x2',String(cam2d.x+BASE_W/cam2d.zoom+50));}return l;}));}
 const dragDom=useRef<{devs:{id:string;el:Element;orig:string}[];cables:{c:Cable;i:number;g:Element;paths:{el:Element;orig:string}[];hide:Element[]}[];ov?:SVGSVGElement;ovd?:SVGSVGElement;k?:number;orig:Element[];ending?:boolean;extraHide?:Element[];wash?:SVGSVGElement}|null>(null);
 /** Transform-only drag: on each move write the dragged groups' transforms and their cables' paths straight to the DOM. */
 function dragDomMove(next:Map<string,{x:number;y:number}>,glide=false){
  const svg=diagram.current;if(!svg)return;if(dragDom.current?.ending)dragDomEnd();
  if(!dragDom.current){const ids=new Set(next.keys()),devs:{id:string;el:Element;orig:string}[]=[];
   // one pass over the map to index groups (a per-id querySelector over a 30k-node map cost ~1 s on a 60-device selection)
   const devIdx=new Map<string,Element>(),cabIdx=new Map<string,Element>(),lblIdx=new Map<string,Element[]>();
   for(const el of svg.querySelectorAll('[data-device],[data-cable],[data-cable-label]')){const d=el.getAttribute('data-device'),c=el.getAttribute('data-cable'),l=el.getAttribute('data-cable-label');if(d&&!devIdx.has(d))devIdx.set(d,el);if(c)cabIdx.set(c,el);if(l)(lblIdx.get(l)??lblIdx.set(l,[]).get(l)!).push(el);}
   for(const id of ids){const el=devIdx.get(id);if(el)devs.push({id,el,orig:el.getAttribute('transform')??''});}
   const big=devs.length>6;
   type K={c:Cable;i:number;g:Element;paths:{el:Element;orig:string}[];hide:Element[];internal:boolean};
   const all=board.cables.map((c,i)=>({c,i})).filter(({c})=>ids.has(c.a.device)||ids.has(c.b.device)).map(({c,i})=>{const g=cabIdx.get(c.id);if(!g)return null;const hide=[...g.querySelectorAll('.cable-boots,circle'),...(lblIdx.get(c.id)??[]),...((g as SVGGraphicsElement).ownerSVGElement?.querySelectorAll(`.end-light[data-light-cable="${CSS.escape(c.id)}"]`)??[])];/* the link lights hide with the boots while the cable is re-routed live */for(const h of hide)(h as SVGElement).style.visibility='hidden';return {c,i,g,paths:[],hide,internal:ids.has(c.a.device)&&ids.has(c.b.device)} as K;}).filter((v):v is K=>Boolean(v));
   // big groups: cords inside the selection ride with it (no re-route); cords crossing its edge re-route per frame
   // (hidden instead when there are very many, or during a multi-device glide where every device moves differently)
   const internal=big?all.filter(k=>k.internal):[],boundary=all.filter(k=>!big||!k.internal),rerouted=glide&&big?[]:boundary.length>60?[]:boundary;
   const hidden=all.filter(k=>!internal.includes(k)&&!rerouted.includes(k));
   // Layer split: the dragged gear and its cables move on their own small <svg> above the map, so the 20k-node map
   // layer is painted once (to hide the originals) instead of on every pointer move.
   let ovDev:SVGSVGElement|undefined,washSvg:SVGSVGElement|undefined;const host=svg.parentElement,ov=document.createElementNS('http://www.w3.org/2000/svg','svg') as SVGSVGElement;
   if(host){ov.setAttribute('class','drag-layer');ov.setAttribute('viewBox',svg.getAttribute('viewBox')??'');ov.setAttribute('preserveAspectRatio',svg.getAttribute('preserveAspectRatio')??'xMidYMid meet');ov.setAttribute('aria-hidden','true');
    const r=svg.getBoundingClientRect(),hr=host.getBoundingClientRect();Object.assign(ov.style,{position:'absolute',left:`${r.left-hr.left}px`,top:`${r.top-hr.top}px`,width:`${r.width}px`,height:`${r.height}px`,pointerEvents:'none',zIndex:'3',background:'none',backgroundImage:'none',willChange:'contents'});
    const NS='http://www.w3.org/2000/svg',wrapC=document.createElementNS(NS,'g');wrapC.setAttribute('class','builder-diagram');ov.appendChild(wrapC);
    for(const k of rerouted){const cl=k.g.cloneNode(true) as Element;wrapC.appendChild(cl);k.paths=[...cl.querySelectorAll('path')].filter(p=>!p.closest('.cable-boots')).map(el=>({el,orig:el.getAttribute('d')??''}));for(const h of cl.querySelectorAll('.cable-boots,circle'))(h as SVGElement).style.visibility='hidden';}
    for(const k of all)(k.g as SVGElement).style.visibility='hidden';
    // devices go on a second overlay that moves as one compositor layer (CSS translate, no repaint)
    const ovd=ov.cloneNode(false) as SVGSVGElement;ovd.style.willChange='transform';ovd.style.zIndex='4';const wrapD=document.createElementNS(NS,'g');wrapD.setAttribute('class','builder-diagram');ovd.appendChild(wrapD);
    for(const k of internal){const cl=k.g.cloneNode(true) as Element;for(const h of cl.querySelectorAll('.cable-boots,circle'))(h as SVGElement).style.visibility='hidden';wrapD.appendChild(cl);}
    for(const d of devs){const dv=at(board,d.id),ps=dv?panelSpec(dv):undefined;let cl:Element;
     if(big&&ps){/* large selections lift a light copy (chassis + jacks as two paths): cloning 60 full faceplates was ~6k nodes */
      cl=document.createElementNS(NS,'g');cl.setAttribute('class','schematic-device is-dragging');cl.setAttribute('transform',d.orig);
      let up='',free='';const linked=linkedSig.get(d.id)??'';for(const pp of ports(dv!)){const j=faceJack(dv!,pp);if(!j)continue;const seg=`M${j.x.toFixed(1)} ${j.y.toFixed(1)}h${j.w.toFixed(1)}v${j.h.toFixed(1)}h${(-j.w).toFixed(1)}z`;if(linked.includes('|'+pp+'|'))up+=seg;else free+=seg;}
      cl.innerHTML=`<rect class="drag-shadow" x="${-ps.w/2+3}" y="${-ps.h/2+9}" width="${ps.w}" height="${ps.h}" rx="6"/><rect x="${-ps.w/2}" y="${-ps.h/2}" width="${ps.w}" height="${ps.h}" rx="2" fill="${ps.body}" stroke="${ps.bezel}" stroke-width="1.2"/>${free?`<path d="${free}" fill="#161d21"/>`:''}${up?`<path d="${up}" fill="#35b27a"/>`:''}`;}
     else{cl=d.el.cloneNode(true) as Element;cl.classList.add('is-dragging');
      if(ps){const sh=document.createElementNS(NS,'rect');sh.setAttribute('class','drag-shadow');sh.setAttribute('x',String(-ps.w/2+3));sh.setAttribute('y',String(-ps.h/2+9));sh.setAttribute('width',String(ps.w));sh.setAttribute('height',String(ps.h));sh.setAttribute('rx','6');cl.insertBefore(sh,cl.firstChild);}}
     wrapD.appendChild(cl);(d.el as SVGElement).style.visibility='hidden';d.el=cl;}
    if(washSvg)host.appendChild(washSvg);host.appendChild(ov);host.appendChild(ovd);ovDev=ovd;}
   dragDom.current={devs,cables:rerouted,ov:host?ov:undefined,ovd:ovDev,wash:washSvg,k:svg.getScreenCTM()?.a??1,orig:host?[...all.map(k=>k.g),...devs.map(d=>devIdx.get(d.id)!)]:[],extraHide:[...hidden,...internal].flatMap(k=>k.hide)};}
  const st=dragDom.current;
  {let same:{x:number;y:number}|null|undefined;for(const d of st.devs){const base=at(board,d.id),q=next.get(d.id);if(!base||!q)continue;const dd={x:q.x-base.x,y:q.y-base.y};if(same===undefined)same=dd;else if(same&&(same.x!==dd.x||same.y!==dd.y))same=null;}
   if(st.ovd&&same){st.ovd.style.transform=`translate(${(same.x*(st.k??1)).toFixed(2)}px,${(same.y*(st.k??1)).toFixed(2)}px)`;}
   else for(const d of st.devs){const base=at(board,d.id),q=next.get(d.id);if(!base||!q)continue;d.el.setAttribute('transform',`translate(${q.x-base.x} ${q.y-base.y}) ${d.orig}`);}}
  if(view==='network')for(const k of st.cables){const da=at(board,k.c.a.device),db=at(board,k.c.b.device);if(!da||!db)continue;const qa=next.get(da.id),qb=next.get(db.id);
   const [ax,ay]=portCoords(da,k.c.a.port),[bx,by]=portCoords(db,k.c.b.port),x1=ax+(qa?qa.x-da.x:0),y1=ay+(qa?qa.y-da.y:0),x2=bx+(qb?qb.x-db.x:0),y2=by+(qb?qb.y-db.y:0);
   const d=cableRoute(k.c,x1,y1,x2,y2,k.i,qa?{x:qa.x-da.x,y:qa.y-da.y}:undefined,qb?{x:qb.x-db.x,y:qb.y-db.y}:undefined);for(const p of k.paths)p.el.setAttribute('d',d);}
 }
 /** Glide a set of devices from → to with DOM transforms (stack members follow their root), then call done(). */
 function glideDom(from:Map<string,{x:number;y:number}>,to:Map<string,{x:number;y:number}>,ms:number,done:()=>void):Tween{
  dragDomEnd();
  const members=(id:string)=>{const d=at(board,id);return d?stackChain(board,d.id).map(m=>m.id):[id];};
  const tw=animate(k=>{const m=new Map<string,{x:number;y:number}>();for(const [id,a] of from){const b=to.get(id)!,p={x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k};for(const mid of members(id))m.set(mid,p);}dragDomMove(m,true);},{ease:motionEase.inOutCubic,duration:ms});
  let fin=false;const finish=()=>{if(fin)return;fin=true;const st=dragDom.current;if(st)st.ending=true;done();requestAnimationFrame(()=>requestAnimationFrame(()=>{if(dragDom.current===st)dragDomEnd();}));};  /* a cancelled glide still commits its target (history stays consistent) */
  const cancel=tw.cancel.bind(tw);tw.cancel=()=>{cancel();finish();};
  tw.done.then(finish);return tw;
 }
 function dragDomEnd(){const st=dragDom.current;dragDom.current=null;if(!st)return;
  for(const h of st.extraHide??[])(h as SVGElement).style.visibility='';
  if(st.ov){st.ov.remove();st.ovd?.remove();st.wash?.remove();for(const e of st.orig)if(e)(e as SVGElement).style.visibility='';for(const k of st.cables)for(const h of k.hide)(h as SVGElement).style.visibility='';return;}
  for(const d of st.devs)d.el.setAttribute('transform',d.orig);for(const k of st.cables){for(const p of k.paths)p.el.setAttribute('d',p.orig);for(const h of k.hide)(h as SVGElement).style.visibility='';}}
 function dragStep(){const g=drag.current,pt=dragPt.current,svg=diagram.current;if(!g||!pt||!svg||!g.moved)return;
  const m=svg.getScreenCTM();if(!m)return;const q=new DOMPoint(pt.cx,pt.cy).matrixTransform(m.inverse());
  const snap=snapPoint(g.id,q.x-g.dx,q.y-g.dy);{const k=JSON.stringify(snap.g);if(k!==guideKey.current){guideKey.current=k;drawGuides(snap.g);}}  /* guides drawn imperatively */
  const lead=g.group.find(mm=>mm.id===g.id)!,ddx=snap.x-lead.x,ddy=snap.y-lead.y;
  const pos=new Map(g.group.map(mm=>[mm.id,[mm.x+ddx,mm.y+ddy]]));const roots=new Set(g.group.map(mm=>mm.id));const next=new Map<string,{x:number;y:number}>();
  for(const v of board.devices){const r=v.stackOn?stackRoot(board,v).id:v.id;const to=pos.get(r);if(roots.has(r)&&to)next.set(v.id,{x:Math.round(Math.max(MIN_X,Math.min(MAX_X,to[0]))),y:Math.round(Math.max(MIN_Y,Math.min(MAX_Y,to[1])))});}
  dragPosRef.current=next;dragDomMove(next);
  if(view==='network'&&siteFramesRef.current.length){const lp=next.get(g.id);const hit=lp?siteFrameAtPoint(siteFramesRef.current,lp.x,lp.y)?.site.id??'':'';setDragSiteId(cur=>cur===hit?cur:hit);}}
 /** Drop: write the board once. The lifted copy stays on the drag layer while React commits the new positions under it
  (originals stay hidden), and is removed two frames later — so the commit render and the map repaint land in
  separate frames instead of one long drop frame. */
 function commitDrag(){if(dragRaf.current){cancelAnimationFrame(dragRaf.current);dragRaf.current=0;dragStep();}const m=dragPosRef.current;dragPosRef.current=null;setDragSiteId('');if(!m){dragDomEnd();setDragPos(null);return;}
  const st=dragDom.current;if(st)st.ending=true;
  const moved=[...m].filter(([id,q])=>{const d=at(board,id);return d&&!d.stackOn&&(d.x!==q.x||d.y!==q.y);});
  // Drop inside a building outline in Network Builder assigns the device (and any stacked children) to that building immediately.
  const dropAssigns:Map<string,string>=new Map();
  if(view==='network'&&siteFramesRef.current.length){
   for(const [id,q] of moved){const d=at(board,id),hit=siteFrameAtPoint(siteFramesRef.current,q.x,q.y);
    if(d&&hit&&d.site!==hit.site.id)dropAssigns.set(id,hit.site.id);}
  }
  if(moved.length){
   const assignList=[...dropAssigns];
   const aMsg=assignList.length===1?`Assigned ${at(board,assignList[0][0])?.name} to ${board.sites?.find(s=>s.id===assignList[0][1])?.name} (synced to World).`:assignList.length>1?`Assigned ${assignList.length} devices to buildings (synced to World).`:'';
   note(aMsg||(moved.length===1?`Moved ${at(board,moved[0][0])?.name}.`:`Moved ${moved.length} devices.`));
   setMoveUndo(u=>({n:(u?.n??0)+1,label:moved.length===1?at(board,moved[0][0])?.name??'device':`${moved.length} devices`}));
  } /* the history entry is named after the move, not the selection */
  setBoard(old=>{
   let next:Board={...old,devices:old.devices.map(d=>{const q=m.get(d.id);return q&&(q.x!==d.x||q.y!==d.y)?{...d,x:q.x,y:q.y}:d;})};
   for(const [id,sid] of dropAssigns){
    next=assignDeviceByDrop(next,id,sid).board;
    for(const child of next.devices)if(child.stackOn&&stackRoot(next,child).id===id&&child.site!==sid)next=assignDeviceByDrop(next,child.id,sid).board;
   }
   return next;
  });setDragPos(null);
  if(st)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(dragDom.current===st)dragDomEnd();}));else dragDomEnd();}
 const [traceFull,setTraceFull]=useState(false),dcTraceOverlay=useRef<SVGGElement>(null);
 // Data Center: cords run in front of the gear, but the cable layer sits under the rack faces; mirror the traced / walkthrough runs on top (display only).
 useEffect(()=>{const g=dcTraceOverlay.current;if(!g)return;const src=[...document.querySelectorAll('.dc-cables .cable-route.trace-run, .dc-cables .cable-route.walk-cable')];g.replaceChildren(...src.map(p=>{const q=p.cloneNode(false) as SVGPathElement;q.removeAttribute('style');return q;}));});
 const [traceId,setTraceId]=useState(resume?.traceId??''),[routeHover,setRouteHoverRaw]=useState(''),routeDragged=useRef(false);
 const setRouteHover=((v:Parameters<typeof setRouteHoverRaw>[0])=>{if(camLiveOn())return;setRouteHoverRaw(v);}) as typeof setRouteHoverRaw; // v36: no hover commits while the camera layer moves
 /** Drag a cable onto a horizontal cable manager to route it through that manager (Data Center elevation). */
 function setRouteVia(cableId:string,mgrId:string){const b=boardRef.current??board,c=b.cables.find(x=>x.id===cableId),m=at(b,mgrId);if(!c||!m)return;const rackOf=(id:string)=>at(b,id)?.rack,keep=((c as {routeVia?:string[]}).routeVia??[]).filter(v=>rackOf(v)!==m.rack);
  update({...b,cables:b.cables.map(x=>x.id===cableId?{...x,routeVia:[...keep,m.id]} as Cable:x)},`Routed ${cableTitle(c)} through ${m.name}${b.racks.find(r=>r.id===m.rack)?` in ${b.racks.find(r=>r.id===m.rack)!.name}`:''}.`);}
 /** v33: power / console cord carry from a service jack (PSU inlet, PDU outlet, console). Legal far ends light up
  (connector C13/C15/C19 ↔ C14/C16/C20 and feed rules from service.ts); releasing on one plugs the cord, releasing on a
  PDU's body picks its nearest free legal outlet, a plain click names the nearest free outlet. Imperative overlay — no
  React render per move. */
 function cordCarry(ev:React.PointerEvent,el:Element){
  const id=el.getAttribute('data-service-port')??'',i=id.lastIndexOf(':'),from={device:id.slice(0,i),port:id.slice(i+1)},dv=at(board,from.device);if(!dv)return;
  const types=serviceTypesFor(dv,from.port);if(!types.length){note(`${dv.name} ${servicePort(dv,from.port)?.label??from.port}: no cord fits this jack.`);return;}
  const legal=new Map<string,CableType>();for(const t of types)for(const x of serviceTargets(board,t,from)){const k=`${x.device.id}:${x.port.port}`;if(!legal.has(k))legal.set(k,t);}
  const host=diagram.current?.parentElement,svgEl=diagram.current;if(!host||!svgEl)return;
  const r0=el.getBoundingClientRect(),hr=host.getBoundingClientRect(),sx=r0.left+r0.width/2,sy=r0.top+r0.height/2,startX=ev.clientX,startY=ev.clientY;
  const jacks=[...svgEl.querySelectorAll('[data-service-port]')];for(const j of jacks){const k=j.getAttribute('data-service-port')!;if(k===id)continue;j.classList.add(legal.has(k)?'svc-ok':'svc-no');}
  const NS='http://www.w3.org/2000/svg',ov=document.createElementNS(NS,'svg');ov.setAttribute('class','cord-carry-layer');Object.assign(ov.style,{position:'absolute',left:'0',top:'0',width:`${hr.width}px`,height:`${hr.height}px`,pointerEvents:'none',zIndex:'5',overflow:'visible'});
  const path=document.createElementNS(NS,'path');path.setAttribute('class',`cord-carry cord-${servicePort(dv,from.port)?.kind??'power'}`);ov.appendChild(path);const head=document.createElementNS(NS,'rect');head.setAttribute('class','cord-carry-head');head.setAttribute('width','12');head.setAttribute('height','9');head.setAttribute('rx','2');ov.appendChild(head);host.appendChild(ov);
  let moved=false;const pdus=[...legal.keys()];cordActive.current=true;dismissHoverNow();
  note(`Carrying a ${CABLE_TYPES[types[0]].label} from ${dv.name} ${servicePort(dv,from.port)?.label??from.port} — ${legal.size?`${legal.size} outlet${legal.size===1?'':'s'} fit (green)`:'no free outlet fits'}. Release on an outlet or a PDU. Esc cancels.`);
  const draw=(x:number,y:number)=>{const ax=sx-hr.left,ay=sy-hr.top,bx=x-hr.left,by=y-hr.top,sag=Math.max(ay,by)+18+Math.abs(bx-ax)*.12;path.setAttribute('d',`M${ax} ${ay} C${ax} ${sag} ${bx} ${sag} ${bx} ${by}`);head.setAttribute('x',String(bx-6));head.setAttribute('y',String(by-4.5));};
  const nearestOn=(devId:string,x:number,y:number)=>{let best:[number,string]|undefined;for(const j of jacks){const k=j.getAttribute('data-service-port')!;if(!k.startsWith(devId+':')||!legal.has(k))continue;const b=j.getBoundingClientRect(),d=Math.hypot(b.left+b.width/2-x,b.top+b.height/2-y);if(!best||d<best[0])best=[d,k];}return best?.[1];};
  const cleanup=()=>{cordActive.current=false;window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);window.removeEventListener('keydown',kd,true);ov.remove();for(const j of jacks)j.classList.remove('svc-ok','svc-no');};
  const plug=(k:string)=>{const t=legal.get(k)!,j=k.lastIndexOf(':'),to={device:k.slice(0,j),port:k.slice(j+1)},td=at(board,to.device),res=plugService(board,from,to,t);
   if(res.board){update(res.board,`Corded ${dv.name} ${servicePort(dv,from.port)?.label??from.port} → ${td?.name} ${td?servicePort(td,to.port)?.label??to.port:to.port} (${CABLE_TYPES[t].label}).`);}else note(res.reason);};
  const mv=(e:PointerEvent)=>{if(!moved&&Math.hypot(e.clientX-startX,e.clientY-startY)<5)return;moved=true;draw(e.clientX,e.clientY);};
  const up=(e:PointerEvent)=>{cleanup();
   if(!moved){const near=pdus.map(k=>{const j=jacks.find(q=>q.getAttribute('data-service-port')===k);const b=j?.getBoundingClientRect();return b?[Math.hypot(b.left-sx,b.top-sy),k] as [number,string]:undefined;}).filter(Boolean).sort((a,b)=>a![0]-b![0])[0];
    if(near){const k=near[1],j=k.lastIndexOf(':'),td=at(board,k.slice(0,j));note(`Drag from ${servicePort(dv,from.port)?.label??from.port} to an outlet. Nearest free fit: ${td?.name} ${td?servicePort(td,k.slice(j+1))?.label??k.slice(j+1):''}.`);}return;}
   const hit=document.elementFromPoint(e.clientX,e.clientY),jk=hit?.closest('[data-service-port]')?.getAttribute('data-service-port');
   if(jk&&jk!==id){if(legal.has(jk)){plug(jk);return;}const j=jk.lastIndexOf(':'),td=at(board,jk.slice(0,j));const res=plugService(board,from,{device:jk.slice(0,j),port:jk.slice(j+1)},types[0]);note(res.reason||`${td?.name??'That jack'} doesn't take this cord.`);return;}
   const devId=hit?.closest('[data-device]')?.getAttribute('data-device');if(devId){const k=nearestOn(devId,e.clientX,e.clientY);if(k){plug(k);return;}}
   note('Cord put back — release it on a highlighted outlet.');};
  const kd=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();cleanup();note('Cord put back.');}};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);window.addEventListener('keydown',kd,true);
 }
 /** Network map: pulling near either plugged end unplugs that end so you can magnet-replug or pull it out;
  dragging the middle of a cord still shows the auto-routing hint. */
 function mapCableDrag(ev:React.PointerEvent,cableId:string){
  const b0=boardRef.current??board,cab=b0.cables.find(x=>x.id===cableId);
  const r=mapStage.current?.getBoundingClientRect();
  if(cab&&r){
   const da=at(b0,cab.a.device),db=at(b0,cab.b.device);
   if(da&&db&&ports(da).includes(cab.a.port)&&ports(db).includes(cab.b.port)){
    const [ax,ay]=toScreen(...portCoords(da,cab.a.port)),[bx,by]=toScreen(...portCoords(db,cab.b.port));
    const end=pickPullOutEnd({x:ev.clientX-r.left,y:ev.clientY-r.top},{x:ax,y:ay},{x:bx,y:by},24);
    if(end){
     ev.stopPropagation();dismissHoverNow();setHoverPort(null);
     wireRef.current={from:end==='a'?cab.a:cab.b,pid:ev.pointerId,sx:ev.clientX,sy:ev.clientY,moved:false,busy:true,cable:cab,fromCableId:cab.id};
     diagram.current?.setPointerCapture(ev.pointerId);
     return;
    }
   }
  }
  const sx=ev.clientX,sy=ev.clientY,g=ev.currentTarget as Element;let chip:HTMLDivElement|null=null;
  const mv=(e:PointerEvent)=>{if(!chip&&Math.hypot(e.clientX-sx,e.clientY-sy)<6)return;if(!chip){routeDragged.current=true;chip=document.createElement('div');chip.className='dnd-route-chip';chip.textContent='Drag near a plugged end to pull the cable out — middle routes itself';document.body.appendChild(chip);}
   chip.style.left=`${e.clientX+14}px`;chip.style.top=`${e.clientY+12}px`;};
  const up=()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);g.classList.remove('is-pressed');if(chip){chip.remove();note('Drag near either plugged end of a cable to pull it out of its port (or open Data Center to route through cable managers).');}};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);}
 function routeDragStart(ev:React.PointerEvent,cableId:string){
  ev.stopPropagation();const sx=ev.clientX,sy=ev.clientY;let moved=false,over='';
  const mgrAt=(x:number,y:number)=>{for(const el of document.elementsFromPoint(x,y)){const id=el.closest('[data-device]')?.getAttribute('data-device')??'',d=id?at(boardRef.current??board,id):undefined;if(d&&/^hcm-/.test(d.modelKey??''))return d.id;}return '';};
  let chip:HTMLDivElement|null=null;
  const mv=(e:PointerEvent)=>{if(!moved&&Math.hypot(e.clientX-sx,e.clientY-sy)<6)return;if(!moved){chip=document.createElement('div');chip.className='dnd-route-chip';document.body.appendChild(chip);}moved=true;routeDragged.current=true;const m=mgrAt(e.clientX,e.clientY);if(m!==over){over=m;setRouteHover(m);}if(chip){chip.textContent=m?`Release to route through ${at(boardRef.current??board,m)?.name??'manager'}`:'Route this cable: release on a horizontal cable manager';chip.classList.toggle('ok',Boolean(m));chip.style.transform=`translate3d(${e.clientX+14}px,${e.clientY+12}px,0)`;}};
  const up=()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);setRouteHover('');chip?.remove();if(!moved)return;const b=boardRef.current??board,c=b.cables.find(x=>x.id===cableId),m=over?at(b,over):undefined;
   if(!c)return;if(!m){note('Release the cable on a horizontal cable manager to route it through that manager.');return;}
   setRouteVia(cableId,m.id);};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);
 }
 const [panning,setPanning]=useState(false),[opticsTray,setOpticsTray]=useState(false),[heldOptic,setHeldOptic]=useState<string|null>(null),[optTarget,setOptTarget]=useState<string>(''),opticGhost=useRef<HTMLDivElement>(null);
 /* v72 manual fitting: the module picker, and the picker to come back to once the hands-on seat / remove finishes */
 const fitMode=useFitMode(),[modPick,setModPick]=useState<PickerRequest|null>(null),pickAfter=useRef<PickerRequest|null>(null),moduleDrag=useRef<{kind:string;pid:number;sx:number;sy:number;moved:boolean}|null>(null),[opticDragging,setOpticDragging]=useState(false);
 /** Optic verdict for a cage: fits and empty, or why not. */
 function opticFit(dv:Device,port:string,kind:string):{ok:boolean;why:string}{if(!isCagePort(dv,port))return {ok:false,why:`${endpointConnectorText(dv,port)}: not a transceiver cage — ${/stack/i.test(endpointConnectorText(dv,port))?'it takes a stacking cable':'plug a cable straight in'}.`};const kinds=opticsForPort(dv,port) as string[],cur=seatedModule(dv,port);if(!kinds.includes(kind))return {ok:false,why:kinds.length?`${endpointConnectorText(dv,port)} takes ${kinds.filter(k=>k!=='empty').slice(0,4).join(', ')} — not ${kind}.`:'Not an optic cage (fixed copper or service port).'};if(cur&&cur!=='empty')return {ok:false,why:`A ${cur} optic is already seated — right-click → Remove it first.`};return {ok:true,why:`Empty ${endpointConnectorText(dv,port)}: ${kind} fits.`};}
 /** Optics that fit the cages on this board, one per kind, with a part number for the first cage that takes it. */
 const [trayBrand,setTrayBrand]=useState<'host'|OpticBrand>('host'); // v42: brand of the modules the tray hands out (host = each switch's own coded part)
 const trayOptics=useMemo(()=>{if(!opticsTray)return [] as TrayOptic[];const seen=new Map<string,TrayOptic>();
  for(const d of board.devices)for(const p of ports(d)){if(!isCagePort(d,p))continue;const conn=String(physicalPortForSlot(d,p)?.connector??'');
   for(const k of opticsForPort(d,p) as string[]){if(k==='empty'||seen.has(k))continue;const sp=opticSpec(k),c=sp&&'color' in sp?(sp as {color:number}).color:0x9ca3af;
    const bp=trayBrand==='host'?undefined:modulesForKind(k,panelSpec(d).brand).find(m=>m.brand===trayBrand)?.pn;
    seen.set(k,{kind:k,label:sp?.label??k,part:bp??trayPart(k,conn),color:'#'+c.toString(16).padStart(6,'0'),latch:/QSFP-DD|OSFP/.test(conn)?'pull-tab':'bail',wide:isQsfpOptic(k)});}}
  return [...seen.values()];},[board,opticsTray,trayBrand]);
 const portUnder=(x:number,y:number)=>{const id=document.elementFromPoint(x,y)?.closest('[data-port]')?.getAttribute('data-port');if(!id)return null;const i=id.lastIndexOf(':');return {device:id.slice(0,i),port:id.slice(i+1)};};
 const dirtyLeft=useRef(false);
 const [swapJob,setSwapJobRaw]=useState<(SwapJob&{commit:()=>void})|null>(null),swapRef=useRef<(SwapJob&{commit:()=>void})|null>(null);
 const setSwapJob=(j:(SwapJob&{commit:()=>void})|null)=>{swapRef.current=j;setSwapJobRaw(j);};
 const boardRef=useRef<Board|null>(null);
 const ghostEl=useRef<HTMLDivElement>(null),ghostKey=useRef(''),[portFlash,setPortFlash]=useState<{e:Endpoint;why:string;n:number}|null>(null);
 /** First-use coach: the learn library's real procedure (first steps) when one matches, plus the per-cable handling note. */
 /** One guide at a time: the procedures library replaces the career path / failure lab overlays (the build guide stays docked left). */
 function openProcedures(id?:string){setCareerOpen(false);setFailOpen(false);setProcOpen({id});}
 function showCoach(kind:CoachKind,title:string,body:string,ctx?:Parameters<typeof procedureFor>[0]){if(coachSeen(kind))return;markCoach(kind);
  let b=body,procId:string|undefined;try{const pr=ctx?procedureFor({...ctx,board}):undefined;if(pr){b=`${body} Full procedure: ${pr.title}.`;procId=pr.id;}}catch{/* built-in note only */}
  setDndCoach({kind,title,body:b,procId});}
 function coachForCable(t:CableType){const m=cableMech(t),k=('cable:'+(m.medium==='fibre'?'fibre':m.medium)) as CoachKind;showCoach(k,`Carrying ${m.label}`,m.procedure,{action:m.medium==='power'?'power-cord':m.medium==='console'?'console':'plug-cable',cableType:t});}
 const [hoverPort,setHoverPortRaw]=useState<Endpoint|null>(null),[paletteOpen,setPaletteOpen]=useState(false),[helpOpen,setHelpOpen]=useState(false);
 const setHoverPort=((v:Parameters<typeof setHoverPortRaw>[0])=>{if(camLiveOn())return;setHoverPortRaw(v);}) as typeof setHoverPortRaw; // v36: no hover commits while the camera layer moves
 const keysRef=useRef<{rotate?:()=>boolean;zoom:()=>void;fit:()=>void;mode:(m:ToolMode)=>void;guide:()=>void;traffic:()=>void;planner:()=>void;health:()=>void;open:()=>void;save:()=>void;exportPack:()=>void;osi:()=>void;undo:()=>void;redo:()=>void;check?:()=>void}>({undo:()=>{},redo:()=>{},osi:()=>{},exportPack:()=>{},health:()=>{},zoom:()=>{},fit:()=>{},mode:()=>{},guide:()=>{},traffic:()=>{},planner:()=>{},open:()=>{},save:()=>{}});
 const rt=useMemo(()=>createRuntime(),[]);
 // Verify step: routed labs default to the L3 traceroute; the learner can switch to the L2 frame path
 const [svcNonce,setSvcNonce]=useState(0); // Services button: reopen a server's Configure tab on its Services section
 const [traceModeRaw,setTraceModeRaw]=useState<'l2'|'l3'|undefined>(undefined);
 const routedLab=useMemo(()=>board.devices.some(d=>isRouterDev(d)&&d.kind!=='firewall'||d.kind==='router'),[board.devices]);
 const traceMode:'l2'|'l3'=traceModeRaw??(routedLab?'l3':'l2');
 const [spacePan,setSpacePan]=useState(false); /* v42: holding Space switches to Hand from any tool */
 useEffect(()=>{const typing=(t:EventTarget|null)=>t instanceof Element&&(Boolean(t.closest('input,textarea,select,[contenteditable],.terminal,.xterm,.cli-log-wrap'))||(!t.closest('.tool-rail,.map-stage,.scene')&&Boolean(t.closest('button,[role=menuitem],[role=tab],[role=switch]')))); /* Space pans over the canvas and from the tool rail; text inputs and terminals always keep Space */
  const dn=(e:KeyboardEvent)=>{if(e.code!=='Space'||e.ctrlKey||e.metaKey||e.altKey||typing(e.target))return;e.preventDefault();if(!e.repeat)setSpacePan(true);};
  const up=(e:KeyboardEvent)=>{if(e.code==='Space')setSpacePan(false);};const blur=()=>setSpacePan(false);
  window.addEventListener('keydown',dn);window.addEventListener('keyup',up);window.addEventListener('blur',blur);return()=>{window.removeEventListener('keydown',dn);window.removeEventListener('keyup',up);window.removeEventListener('blur',blur);};},[]);
 const [toolMode,setToolMode]=useState<ToolMode>((resume?.toolMode as ToolMode|undefined)??'select'),[trayOpen,setTrayOpen]=useState(resume?.trayOpen??true),[simMode,setSimMode]=useState<'realtime'|'simulation'>(resume?.simMode??'realtime');
 const [pdus,setPdus]=useState<PduRecord[]>(resume?.pdus??[]),[selPdu,setSelPdu]=useState<number|undefined>(),[simEvents,setSimEvents]=useState<SimEvent[]>(resume?.simEvents??[]),[simCursor,setSimCursor]=useState(resume?.simCursor??-1),[simPlaying,setSimPlaying]=useState(false);
 const [pduFrom,setPduFrom]=useState(''),[inspectId,setInspectId]=useState(''),[inspTab,setInspTab]=useState<'physical'|'config'|'desktop'|'facility'>(resume?.inspTab??'physical');
 // v33: map notes live on the board, so adding, editing, moving and deleting one goes through undo / redo and saves with
 // the layout. Notes kept by older builds in their own storage key move onto the board once.
 const notes=board.notes??[];
 const setNotes=(f:(v:MapNote[])=>MapNote[])=>setBoard(old=>{const n=f(old.notes??[]);return {...old,notes:n.length?n:undefined};});
 useEffect(()=>{if(resume)return;const old=loadNotes();if(!old.length)return;setBoard(b=>({...b,notes:[...(b.notes??[]),...old.filter(o=>!(b.notes??[]).some(x=>x.id===o.id))]}));try{localStorage.removeItem(NOTES_KEY);}catch{/* private mode */}},[]);
 const pduSeq=useRef(resume?.pduSeq??1),tidyNext=useRef(false);
 // ── v34: bottom dock (Events · Simulation · PDUs/Scenarios · Console · Check results), network event log, scenarios ──
 const evTyped=useRef(new Set<string>());
 /* v45 QA P2-13: stage-wide "is X open" questions as classes, not :has() (stageFlags.ts) */
 const mainRef=useRef<HTMLElement|null>(null);
 useEffect(()=>{const m=mainRef.current;return m?watchStageFlags(m):undefined;},[]);
 const [paletteQuery,setPaletteQuery]=useState('');
 /* the "You are here" trail sits over the workspace bar's own flexible slot (main.tsx): it takes the bar's free width and
    shortens, instead of sliding under the workspace buttons. It stays in the Builder's DOM; only its box follows the slot. */
 const [ctxBox,setCtxBox]=useState<{l:number;w:number}|null>(null);
 useLayoutEffect(()=>{const el=document.querySelector<HTMLElement>('nav.workspaces .ws-context-slot');if(!el)return;
  /* under 150 px of free width the trail hides (w 0) rather than fall back to a fixed spot that could sit under a button */
  const f=()=>{const r=el.getBoundingClientRect();setCtxBox(b=>{const n=r.width>=150?{l:Math.round(r.left),w:Math.round(r.width)}:{l:Math.round(r.left),w:0};return b?.l===n.l&&b?.w===n.w?b:n;});};
  f();const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(f):null;ro?.observe(el);ro?.observe(el.parentElement!);window.addEventListener('resize',f);return()=>{ro?.disconnect();window.removeEventListener('resize',f);};},[]);
 const worldModeRef=useRef(false);worldModeRef.current=viewProp==='world';
 /* Plans owns its own keys: the map shortcuts (Alt+letters, ?, Delete, Esc, Ctrl+A/C/V) stay out; File, Undo/Redo and the ⌘K palette still work */
 const plansRef=useRef(false);plansRef.current=viewProp==='plans';
 /* v48 QA P1-1: NOT read() here — useRef's argument is evaluated on every render, and read() parses the whole saved workspace
    (4 MB on a 2000-device world, ~0.9 s per render). The ref is filled with the live board on every render below. */
 const tour2d=useRef<{show2D:boolean;view:string;board:Board}|null>(null) as React.MutableRefObject<{show2D:boolean;view:string;board:Board}>;
 /* v47: a tour stop is always visible — the stop's devices pulse (and its cables glow), even when the camera is already framed */
 /* v47: the selection bar never covers a site frame or its name plate (World → Builder hand-off) — if it would, it docks at the
    bottom of the map instead; re-checked whenever the selection, the camera or the frames change */
 const siteBlockers=useRef<()=>DOMRect[]>(()=>[]);
 /* v48 re-check P2: the floating live-guide card never covers a site's name plate — it moves to the other bottom corner */
 useLayoutEffect(()=>{const lg=document.querySelector('main.builder .live-guide') as HTMLElement|null;if(!lg)return;
  const place=()=>{if(!lg.isConnected)return;
   /* plates first (a card over a hull's border line is fine, over its name is not); v51 QA P2: in the Data Center the rack devices
      too (staging-bench PCs and phones) — the first corner that covers nothing, else the one that covers least */
   const dc=Boolean(document.querySelector('main.builder .rack-elevation, main.builder [data-view=dc]'))||tour2d.current?.view==='dc';
   const cost=()=>{const r=lg.getBoundingClientRect();const hit=(q:DOMRect)=>q.width>0&&r.left<q.right&&r.right>q.left&&r.top<q.bottom&&r.bottom>q.top;
    let n=0;for(const e of document.querySelectorAll('main.builder .site-plate'))if(hit(e.getBoundingClientRect()))n+=1000;
    if(dc)for(const e of document.querySelectorAll('main.builder g.schematic-device')){const q=e.getBoundingClientRect();if(!hit(q)||q.height>window.innerHeight*.5)continue; /* a whole rack is not one device */
     n+=Math.max(0,Math.min(r.right,q.right)-Math.max(r.left,q.left))*Math.max(0,Math.min(r.bottom,q.bottom)-Math.max(r.top,q.top))/(q.width*q.height);}return n;}; /* the share of each device covered */
   const opts=[[],['lg-flip'],['lg-hflip'],['lg-flip','lg-hflip']];let best:string[]=[],bc=Infinity;
   for(const o of opts){lg.classList.remove('lg-left','lg-flip','lg-hflip');if(o.length)lg.classList.add(...o);const c=cost();if(c<bc){bc=c;best=o;}if(c===0)break;}
   lg.classList.remove('lg-flip','lg-hflip');if(best.length)lg.classList.add(...best);};
  place();const t1=window.setTimeout(place,700),t2=window.setTimeout(place,1600);return ()=>{window.clearTimeout(t1);window.clearTimeout(t2);};});
 useLayoutEffect(()=>{const bar=document.querySelector('main.builder .map-stage > .sel-bar:not(.sel-bar-3d)') as HTMLElement|null;if(!bar)return;
  /* v48 QA P2-2: what matters is a site's name plate and its border line (the frame's inside is just map) — try the top spot,
     then the bottom one, and keep whichever crosses neither (top if both are clear or both are blocked) */
  const blockers=()=>{const out:(DOMRect&{w?:number})[]=[];for(const e of document.querySelectorAll('main.builder .site-plate'))out.push(Object.assign(e.getBoundingClientRect(),{w:3})); /* a covered name plate is worse than a crossed border line */
   /* v49: site outlines are rounded hull paths — their stroke, sampled along the path, is the obstacle */
   /* only hulls whose box reaches the bar's two candidate spots are sampled (a 56-site world has 56 hulls; sampling all of them on every render cost seconds) */
   const zone=bar.getBoundingClientRect(),st=bar.closest('.map-stage')?.getBoundingClientRect(),zt=Math.min(zone.top,st?st.top:zone.top),zb=st?st.bottom:zone.bottom;
   for(const f of document.querySelectorAll<SVGPathElement>('main.builder [data-site-frame] > .site-hull')){const hb=f.getBoundingClientRect();if(!hb.width||hb.right<zone.left-8||hb.left>zone.right+8||hb.bottom<zt||hb.top>zb)continue;const n=f.getTotalLength?.()??0,m=f.getScreenCTM();if(!n||!m)continue;const k=Math.min(600,Math.max(48,Math.ceil(n*Math.hypot(m.a,m.b)/8))); /* v49: a sample every ~8 screen px, so a bar can't slip between samples */for(let i=0;i<k;i++){const q=f.getPointAtLength(n*i/k),x=m.a*q.x+m.c*q.y+m.e,y=m.b*q.x+m.d*q.y+m.f;out.push(new DOMRect(x-5,y-5,10,10));}}return out.filter(q=>q.width>0);};
  siteBlockers.current=blockers;
  const hits=()=>{const br=bar.getBoundingClientRect();let n=0;for(const r of blockers())if(br.left<r.right&&br.right>r.left&&br.top<r.bottom&&br.bottom>r.top)n+=(r as {w?:number}).w??1;return n;};
  const place=()=>{if(!bar.isConnected)return;bar.classList.remove('sel-bar-low');const top=hits();if(!top)return;bar.classList.add('sel-bar-low');if(hits()>=top)bar.classList.remove('sel-bar-low');};
  place();/* and again once a glide / the hand-off framing has landed (plates move with the camera, not with a render) */const t1=window.setTimeout(place,700),t2=window.setTimeout(place,1600);return ()=>{window.clearTimeout(t1);window.clearTimeout(t2);};});
 const [hlOpen,setHlOpen]=useState(false);
 /* v50 one device-action model for every view. Views that are not the 2D map ask for the same menu / panels with
      window.dispatchEvent(new CustomEvent('atlas:device-menu',{detail:{id,port?,x,y}}))   — the shared right-click menu at the pointer
      window.dispatchEvent(new CustomEvent('atlas:device-open',{detail:{id,what:'config'|'cli'|'port'|'explain'|'physical',port?}}))
    and the Diagram / 3D city / 3D bench need nothing: a right-click on one of their devices is bridged here. */
 const devApi=useRef<{menu:(id:string,x:number,y:number,port?:string)=>void;open:(id:string,what:string,port?:string)=>void}>({menu:()=>{},open:()=>{}});
 devApi.current={menu:(id,x,y,port)=>{if(!at(board,id))return;dismissHoverNow();select(id);setCtx({kind:port?'port':'device',id,...(port?{port}:{}),x,y});},
  open:(id,what,port)=>{if(!at(board,id))return;if(what==='cli')openCLI(id);else if(what==='port'&&port){inspectPort({device:id,port});revealInspector();}else if(what==='explain'&&port)setExplain({kind:'port',e:{device:id,port}});else if(what==='physical'||what==='explain')openConfig(id,'physical');else openConfig(id,'config');}};
 const diagramShownRef=useRef(false),diagramFit=useRef<(()=>void)|null>(null),diagramPositions=useRef<ReadonlyMap<string,{x:number;y:number}>|null>(null),keepFocus=useRef(false);
 const [diagramPortDevice,setDiagramPortDevice]=useState('');
 /* Packet Tracer parity: with a cable in hand, clicking a device on the 2D map opens its port list at the click */
 const [portPick,setPortPick]=useState<{device:string;x:number;y:number}|null>(null);
 useEffect(()=>{if(portPick)setPortPick(null);},[pendingCable,cam2d.x,cam2d.y,cam2d.zoom]); // eslint-disable-line react-hooks/exhaustive-deps /* the map moved (the list would float away from its device) or any change to the cable in hand (first end set by a port click, put down) closes a stale list */
 const cameraApi=useRef<{zoom:(factor:number)=>void;focus:(id:string)=>void}|null>(null);
 const [cable3d,setCable3d]=useState<{id:string;pt:{x:number;y:number}}|null>(null),[pinCable,setPinCable]=useState<{id:string;pt?:{x:number;y:number}}|null>(null),[replug,setReplug]=useState<'a'|'b'|null>(null),[cableMsg,setCableMsg]=useState(''),[traceN,setTraceN]=useState(0);
 /* v51: the compact device card (views without a right panel) takes the first corner of the stage where it covers none of the
    canvas's own floating UI (view cube, toolbars, rails, tips, guide cards); it re-places itself when the window resizes, when
    floating UI comes or goes, and when a stage class flip moves floating UI (the steps drop below the view cube) */
 const placeFloat=useCallback((el:HTMLElement|null)=>{if(!el)return;
  el.style.setProperty('margin','0','important'); /* the side tray's offset for stage overlays does not apply: the spot is measured in window coordinates (the card used to land a tray's width right of it) */
  /* v51: the compact device card (views without a right panel) takes the first spot on the stage where it covers none of the
     page's own UI — toolbars, rails, the view cube, tips, guide cards, the DC setup — found by hit-testing a grid of points */
  const BG='.scene,.stage-fill,.rack-webgl,.lab-stage,main.builder,body,html,.dc-floor-host,.dc-root,.dc-canvas,.map-stage,.builder-diagram';
  /* the stage's own UI, found once per placement by hit-testing a 16 px grid: each hit climbs to its top-level box (the child of a
     background container), so a toolbar, a tip chip or the DC setup sheet counts as one rectangle */
  /* v51 QA P1-1: what counts as an obstacle — anything you can use or read: controls, devices and rack slots (also inside the map's
     SVG), sheets, guide cards, toasts; plain backgrounds and the empty 3D canvas are free */
  const MEAN='button,a[href],input,select,textarea,summary,label,[role=button],[role=tab],[role=slider],[role=menuitem],[tabindex]:not([tabindex="-1"]),[data-device],[data-slot],[data-port],.dc-cab,.dc-setup,.dc-setup-sheet,.teach-toast,.status-toast,.live-guide,.map-card,.pro-tip,.next-step,.tour-card';
  const obstacles=(st:DOMRect,band:(x:number,y:number)=>boolean,step=20)=>{const seen=new Set<Element>(),out:DOMRect[]=[];for(let y=st.top+2;y<st.bottom;y+=step)for(let x=st.left+2;x<st.right;x+=step){if(!band(x,y))continue;
    for(const e of document.elementsFromPoint(x,y)){if(e===el||el.contains(e))continue;if(e.tagName==='CANVAS')break;
     const m=e.closest(MEAN);let r:Element|null=m&&!m.matches(BG)?m:null;
     if(!r&&!e.closest('svg')&&!e.matches(BG)){r=e;while(r.parentElement&&!r.parentElement.matches(BG))r=r.parentElement;}
     if(!r)break; /* a bare background or map line: free */
     if(!seen.has(r)){seen.add(r);out.push(r.getBoundingClientRect());}break;}}return out;};
  const place=()=>{const st=(document.querySelector('.scene.full-canvas')??document.querySelector('main.builder'))?.getBoundingClientRect();if(!st)return;
   if(el.matches(':hover,:focus-within,.open'))return; /* never move a card the learner is using */
   el.classList.remove('di-pill');const w=el.offsetWidth,h=el.offsetHeight,m=12,g=6;el.style.pointerEvents='none';
   /* a re-check (UI came or went) first looks only under the card itself: still clear → stay */
   const cur=el.getBoundingClientRect();if(el.style.top&&cur.width&&!el.dataset.pill){const here=obstacles(st,(x,y)=>x>=cur.left-g&&x<=cur.right+g&&y>=cur.top-g&&y<=cur.bottom+g,12);if(!here.length){el.style.pointerEvents='';return;}}
   /* only the bands the card can sit in are scanned: the right and left columns, the top and bottom rows */
   const bw=w+m+g+56,bh=h+m+g;const obs=obstacles(st,(x,y)=>x>=st.right-bw||x<=st.left+bw||y<=st.top+bh||y>=st.bottom-bh);
   const area=(x:number,y:number)=>obs.reduce((a,r)=>a+Math.max(0,Math.min(x+w+g,r.right)-Math.max(x-g,r.left))*Math.max(0,Math.min(y+h+g,r.bottom)-Math.max(y-g,r.top)),0);
   const cands:[number,number][]=[];for(let y=st.top+m;y+h<=st.bottom-m;y+=14)cands.push([st.right-w-m,y]);for(let x=st.right-w-m-40;x>=st.left+m;x-=32)cands.push([x,st.top+m]);
   for(let y=st.top+m;y+h<=st.bottom-m;y+=14)cands.push([st.left+m+56,y]);for(let x=st.right-w-m-40;x>=st.left+m;x-=32)cands.push([x,st.bottom-h-m]);
   let ok=cands[0]??[st.right-w-m,st.top+m],best=Infinity;for(const c of cands){const k=area(c[0],c[1]);if(k<best){best=k;ok=c;}if(k===0)break;} /* the first clear spot… */
   /* …else it becomes a small pill ("access-1 ▸") in the clearest small spot, and opens on hover / click */
   if(best>0){el.classList.add('di-pill');el.dataset.pill='1';const pw=el.offsetWidth,ph=el.offsetHeight;const areaP=(x:number,y:number)=>obs.reduce((a,r)=>a+Math.max(0,Math.min(x+pw+g,r.right)-Math.max(x-g,r.left))*Math.max(0,Math.min(y+ph+g,r.bottom)-Math.max(y-g,r.top)),0);
    const pc:[number,number][]=[];for(let y=st.top+m;y+ph<=st.bottom-m;y+=10)pc.push([st.right-pw-m,y],[st.left+m+56,y]);for(let x=st.right-pw-m;x>=st.left+m;x-=24)pc.push([x,st.top+m],[x,st.bottom-ph-m]);
    best=Infinity;for(const c of pc){const k=areaP(c[0],c[1]);if(k<best){best=k;ok=c;}if(k===0)break;}}else delete el.dataset.pill;
   el.style.pointerEvents='';
   if(el.dataset.pill){const pw=el.offsetWidth,ph=el.offsetHeight,rightSide=ok[0]+pw/2>st.left+st.width/2,low=ok[1]+ph/2>st.top+st.height/2; /* a pill opens toward the stage's middle */
    el.style.left=rightSide?'auto':`${Math.round(ok[0])}px`;el.style.right=rightSide?`${Math.round(window.innerWidth-ok[0]-pw)}px`:'auto';
    el.style.top=low?'auto':`${Math.round(ok[1])}px`;el.style.bottom=low?`${Math.round(window.innerHeight-ok[1]-ph)}px`:'auto';}
   else{el.style.left=`${Math.round(ok[0])}px`;el.style.top=`${Math.round(ok[1])}px`;el.style.right='auto';el.style.bottom='auto';}};
  place();window.requestAnimationFrame(place);const ts=[500,1200,2500].map(d=>window.setTimeout(place,d)); /* other floating UI settles late (the stepper moves clear of the view cube) */
  /* and whenever floating UI appears or goes (a tip, a guide card): debounced, element additions/removals only; and when a class
     flip on the stage moves floating UI without adding anything (has-viewcube drops the Build steps ~200 px): the class
     attribute of .lab-stage / .scene only — not style, not the subtree (the view cube writes its style every frame) */
  let deb=0;const again=()=>{for(const g of document.querySelectorAll('.live-guide'))mc.observe(g,{attributes:true,attributeFilter:['class']});/* the guide card changes corners by class: a shorter stage (the CLI open) makes the two meet */window.clearTimeout(deb);deb=window.setTimeout(place,500);};const mo=new MutationObserver(again),mc=new MutationObserver(again);const host=document.querySelector('main.builder');if(host)mo.observe(host,{childList:true,subtree:true});
  for(const s of document.querySelectorAll('.lab-stage,.scene.full-canvas'))mc.observe(s,{attributes:true,attributeFilter:['class']});
  el.addEventListener('pointerleave',again); /* it never moves under the pointer: look again once the pointer is gone */
  window.addEventListener('resize',place);return ()=>{ts.forEach(t=>window.clearTimeout(t));window.clearTimeout(deb);mo.disconnect();mc.disconnect();window.removeEventListener('resize',place);};},[]);
 /* v51: Esc from the map minimizes the dock only when nothing ahead of it in the Esc order is pending:
    menus → dialogs → selection (devices, ports, cables, a held cable) → the dock */
 const escIdle=useRef<()=>boolean>(()=>false);
 escIdle.current=()=>!ctx&&!document.querySelector('.context-menu,.menu-list:not(.context-menu .menu-list),[role=dialog]:not(.bottom-dock [role=dialog]),.cmd-palette')
  &&!(pick&&document.querySelector('.sel-chip,.sel-bar,[data-device] [role=button][aria-pressed=true]'))/* the remembered device alone is not a pending selection */&&!multi.length&&!focus&&!portSel.length&&!selCables.length&&!pendingCable&&!connecting;
 useEffect(()=>{const menu=(e:Event)=>{const d=(e as CustomEvent<{id:string;x:number;y:number;port?:string}>).detail;if(d?.id)devApi.current.menu(d.id,d.x,d.y,d.port);};
  const open=(e:Event)=>{const d=(e as CustomEvent<{id:string;what?:string;port?:string}>).detail;if(d?.id)devApi.current.open(d.id,d.what??'config',d.port);};
  const cm=(e:MouseEvent)=>{if(e.defaultPrevented)return;const t=e.target instanceof Element?e.target:null;if(!t)return;
   if(t.closest('.world-view')){const h=(window as unknown as {__worldZoom?:{hover?:string}}).__worldZoom?.hover;if(h){e.preventDefault();devApi.current.menu(h,e.clientX,e.clientY);}}};
  /* hardware's 3D hooks (src/motion/scene3dEvents.ts): right-click → the shared menu; double-click → Configure, without taking
     keyboard focus from the 3D canvas (its camera keys keep working) */
  const c3=(e:Event)=>{const d=(e as CustomEvent<Scene3dTarget>).detail;if(!d||d.kind==='canvas'||!d.id)return;devApi.current.menu(d.id,d.x,d.y,d.kind==='port'?d.port:undefined);};
  const s3=(e:Event)=>{const d=(e as CustomEvent<Scene3dTarget&{via?:string}>).detail;if(!d?.id||d.via!=='dblclick')return;keepFocus.current=true;devApi.current.open(d.id,d.kind==='port'&&d.port?'port':'config',d.port);};
  window.addEventListener('atlas:device-menu',menu);window.addEventListener('atlas:device-open',open);document.addEventListener('contextmenu',cm,true);
  window.addEventListener(SCENE3D_CONTEXT,c3);window.addEventListener(SCENE3D_SELECT,s3);
  (window as unknown as {__atlasDevice?:unknown}).__atlasDevice={menu:(id:string,x:number,y:number,port?:string)=>devApi.current.menu(id,x,y,port),open:(id:string,what='config',port?:string)=>devApi.current.open(id,what,port)};
  return ()=>{window.removeEventListener('atlas:device-menu',menu);window.removeEventListener('atlas:device-open',open);document.removeEventListener('contextmenu',cm,true);window.removeEventListener(SCENE3D_CONTEXT,c3);window.removeEventListener(SCENE3D_SELECT,s3);};},[]);
 /* v49: hovering a legend entry lights that VLAN / subnet / VRF's cables and the ports at their ends; everything else dims */
 const segFocus=(label:string|null)=>{const sv=diagram.current;if(!sv)return;for(const e of sv.querySelectorAll('[data-seg-on]'))e.removeAttribute('data-seg-on');
  if(!label){sv.removeAttribute('data-seg-focus');return;}sv.setAttribute('data-seg-focus','');
  for(const r of sv.querySelectorAll<SVGPathElement>('path.cable-route[data-seg]')){if(r.getAttribute('data-seg')!==label)continue;r.setAttribute('data-seg-on','');const g=r.closest('[data-cable]');if(!g)continue;g.setAttribute('data-seg-on','');
   for(const k of ['data-end-a','data-end-b']){const v=g.getAttribute(k);if(v)sv.querySelector(`[data-port="${CSS.escape(v)}"]`)?.setAttribute('data-seg-on','');}}};
 const pulseIv=useRef(0);
 const clearPulse=()=>{window.clearInterval(pulseIv.current);pulseIv.current=0;document.querySelectorAll('main.builder [data-tour-pulse],main.builder [data-tour-keep]').forEach(e=>{e.removeAttribute('data-tour-pulse');e.removeAttribute('data-tour-keep');});diagram.current?.removeAttribute('data-tour-focus');};
 useEffect(()=>{const sv=diagram.current;if(!sv)return;const off=()=>{if(sv.hasAttribute('data-tour-focus'))clearPulse();};sv.addEventListener('pointerdown',off);return ()=>sv.removeEventListener('pointerdown',off);});
 /* v48: one batched write per tick (no React state), the previous stop's pulse cleared first; a re-mounted faceplate (zoom tier
    change after the glide) is re-marked on the next tick; the whole pulse ends after ~2.4 s */
 /* v48 QA P2-1: a stop whose set spans the whole board (so the framing can't change) dims everything else for the pulse, so the
    stop's own devices stand out; a set that is the whole board just pulses */
 const tourPulse=(ids:readonly string[],b?:Board)=>{clearPulse();if(!ids.length)return;const want=new Set(ids);let n=0;
  if(b&&want.size<b.devices.length*.8)diagram.current?.setAttribute('data-tour-focus','');
  const mark=()=>{const sv=diagram.current;if(!sv)return;for(const e of sv.querySelectorAll<SVGGElement>('g[data-device]'))if(!e.hasAttribute('data-tour-pulse')&&want.has(e.getAttribute('data-device')!))e.setAttribute('data-tour-pulse','');};
  /* the pulse ends after ~2.4 s; the dimming stays until the next stop, the end of the tour, or a press on the map */
  window.setTimeout(mark,380);pulseIv.current=window.setInterval(()=>{mark();if(++n>=8){window.clearInterval(pulseIv.current);pulseIv.current=0;document.querySelectorAll('main.builder [data-tour-pulse]').forEach(e=>e.removeAttribute('data-tour-pulse'));if(diagram.current?.hasAttribute('data-tour-focus'))for(const e of diagram.current.querySelectorAll('g[data-device]'))if(want.has(e.getAttribute('data-device')!))e.setAttribute('data-tour-keep','');}},300);};
 useEffect(()=>registerTourHost({name:'2d-map',visible:()=>tour2d.current.show2D&&!worldModeRef.current&&!document.hidden&&Boolean(document.querySelector('main.builder svg.builder-diagram')),
  focusDevice:async id=>{const b=tour2d.current.board;if(!at(b,id))return {ok:false,reason:'not on this map'};select(id);window.setTimeout(()=>fitRef.current([id],{maxZoom:1.1}),40);tourPulse([id],b);window.setTimeout(()=>{const el=document.querySelector(`[data-device="${id}"]`);if(el)ringElement(el,at(b,id)?.name??'',4000);},420);return {ok:true};},
  focusBuilding:async sid=>{const ids=devicesIn(tour2d.current.board,sid).map(d=>d.id);if(!ids.length)return {ok:false,reason:'no devices in that building'};window.setTimeout(()=>fitRef.current(ids,{maxZoom:1.1}),40);tourPulse(ids,tour2d.current.board);return {ok:true};},
  focusRoom:async(sid,zid)=>{const b=tour2d.current.board,ids=devicesIn(b,sid).filter(d=>d.zone===zid&&d.kind!=='power').map(d=>d.id);if(!ids.length)return {ok:true};window.setTimeout(()=>fitRef.current(ids,{maxZoom:1}),40);tourPulse(ids,b);return {ok:true};},
  focusPath:async (ids,how)=>{const b=tour2d.current.board,cs:string[]=[];for(let i=0;i+1<ids.length;i++){const c=b.cables.find(c=>(c.a.device===ids[i]&&c.b.device===ids[i+1])||(c.b.device===ids[i]&&c.a.device===ids[i+1]));if(c)cs.push(c.id);}
   setHighlight(cs);const on=ids.filter(x=>at(b,x));if(!on.length)return {ok:false,reason:'not on this map'};window.setTimeout(()=>fitRef.current(on,{maxZoom:on.length<=3?1:1.2}),40);tourPulse(on,b);if(how?.blocked)window.setTimeout(()=>{const el=document.querySelector(`[data-device="${ids[ids.length-1]}"]`);if(el)ringElement(el,'Stopped here',6000,true);},420);return {ok:true};},
  clear:()=>{setHighlight([]);clearRing();clearPulse();}}),[]);// eslint-disable-line react-hooks/exhaustive-deps
 /* a mission owns the guide surface: other guides and learning panels step aside */
 /** v49: the learner's guidance level (Guided / Hints / Solo) — the picker inside the Mission Guide; remembered for the next mission */
 const missionGuidance=():'guided'|'hints'|'solo'|undefined=>{try{const v=localStorage.getItem('atlas.mission.guidance');return v==='guided'||v==='hints'||v==='solo'?v:undefined;}catch{return undefined;}};
 function startMission(id:string,title?:string){dismissToolboxes('guide');setHowto(null);setLearnHost(null);setHowtoOpen(false);setCheckOpen(false);setMissionFolded(false);setMissionRef({id,title});setCliErrs(0);}
 useEffect(()=>{const f=()=>setPaletteOpen(true);window.addEventListener('atlas:palette',f);if((window as unknown as {__atlasPalettePending?:boolean}).__atlasPalettePending){(window as unknown as {__atlasPalettePending?:boolean}).__atlasPalettePending=false;window.setTimeout(()=>setPaletteOpen(true),200);}return()=>window.removeEventListener('atlas:palette',f);},[]);
 /* v46: a Handbook card's "Do it in the app" links open the matching tool */
 function openHbLink(l:HandbookLinkReq){if(l.kind!=='protocol-lab'&&l.kind!=='academy')setLearnHost(null);
  if(l.kind==='lab'){const lp=LAB_PRESETS.find(x=>x.id===l.id||x.label===l.id);if(lp)loadLab(lp.id);else note(`Lab ${l.id} is not available.`);return;}
  if(l.kind==='howto'){openLadderItem({id:l.id,kind:'howto',ref:l.id,title:l.label});return;}
  if(l.kind==='exercise'){openLadderItem({id:l.id,kind:'exercise',ref:l.id,title:l.label});return;}
  if(l.kind==='day-one'){openLadderItem({id:l.id,kind:'dayone',ref:l.id,title:l.label});return;}
  if(l.kind==='protocol-lab'){setLearnHost('protolab');return;}
  if(l.kind==='academy'){setLearnHost('academy');return;}
  if(l.kind==='dc-guide'){if(view!=='dc')onNavigate?.('datacenter');window.setTimeout(()=>startDcGuide(l.id==='expert'?'expert':'simple'),view==='dc'?0:500);}}
 const hbLinkRef=useRef(openHbLink);hbLinkRef.current=openHbLink;
 /* v46 Project Studio bridge: "Open in Builder / Diagram / DC / World" loads the design; a MOP step's Type it / Do it for me /
    Verify / Roll back runs on the live board; the Field Handbook opens on a card from anywhere */
 useEffect(()=>{
  const doOpen=(o:StudioOpen|null)=>{if(!o)return;if(o.lab&&typeof o.lab==='object'){let lb:Board;/* v47: any incoming board (live, or saved JSON from localStorage / a file) goes through the saved-workspace loader first */try{lb=parseBoard(JSON.stringify(o.lab));}catch(e){note(`Could not open that project board: ${(e as Error).message}`);return;}startTransition(()=>{setProjectId(undefined);setProjectName(o.name??'Project Studio');setProjectNotes('');replace(lb,o.note??`Project Studio: ${o.name??'project'} — the planned network is on the map (Ctrl+Z restores the previous workspace).`,'project');});window.setTimeout(()=>fitRef.current(),260);}else if(o.lab){const l=LAB_PRESETS.find(x=>x.id===o.lab||x.label===o.lab);if(l){setProjectId(undefined);setProjectName(o.name??l.label);setProjectNotes('');loadLab(l.id);}}if(o.diagram)withViewTransition(()=>{setNet3d(false);setDiagramOn(true);},{kind:'view'});};
  const doRun=(r:StudioRun|null)=>{if(!r)return;const b=boardRef.current??board,want=(r.device??'').toLowerCase();
   const d=b.devices.find(x=>x.id===r.device||x.name.toLowerCase()===want)??b.devices.find(x=>x.kind==='switch'&&!noNetCfg(x));
   if(!d){note(`${r.label}: there is no device on the map yet — open the design first (Design ▸ Open in Network Builder).`);return;}
   if(r.device&&d.name.toLowerCase()!==want&&d.id!==r.device)note(`${r.label}: no "${r.device}" on this map — using ${d.name}.`);
   select(d.id);/* v45 QA P2-13: a transition — React renders the big board update in slices and keeps the page responsive */startTransition(()=>{if(r.mode==='type')guideTypeCli(d.id,r.lines);else runCommands({device:d.id,lines:r.lines});});};
  doOpen(consumeStudioOpen());
  // Drain handoffs now: leaving before the delayed action must never replay it on a later board.
  const run=takeRun(),link=takeLink(),sourceBoard=board;
  const runTimer=window.setTimeout(()=>{if(run&&boardRef.current===sourceBoard)doRun(run);},400),linkTimer=window.setTimeout(()=>{if(link&&boardRef.current===sourceBoard)hbLinkRef.current(link);},300);
  const fo=(e:Event)=>doOpen(consumeStudioOpen((e as CustomEvent<StudioOpen>).detail)),fr=(e:Event)=>{takeRun();doRun((e as CustomEvent<StudioRun>).detail);},fh=(e:Event)=>{setHbCard((e as CustomEvent<string>).detail||undefined);setLearnHost('handbook');};
  window.addEventListener('atlas:studio-open',fo);window.addEventListener('atlas:studio-run',fr);window.addEventListener('atlas:handbook',fh);const fl=(e:Event)=>{takeLink();hbLinkRef.current((e as CustomEvent<HandbookLinkReq>).detail);};window.addEventListener('atlas:handbook-link',fl);
  return()=>{window.clearTimeout(runTimer);window.clearTimeout(linkTimer);window.removeEventListener('atlas:studio-open',fo);window.removeEventListener('atlas:studio-run',fr);window.removeEventListener('atlas:handbook',fh);window.removeEventListener('atlas:handbook-link',fl);};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 /* v43 QA P2-11: 3D tool keys (B box-select, WASD…) work as soon as the 3D view is shown and whenever the pointer is over it —
    the scene's canvas takes keyboard focus unless the user is typing somewhere */
 useEffect(()=>{const typingNow=()=>{const a=document.activeElement;return Boolean(a&&a!==document.body&&a.closest('input,textarea,select,[contenteditable],.terminal,.xterm,[role=dialog]'));};
  const grab=(c:Element|null)=>{if(c instanceof HTMLCanvasElement&&!typingNow()&&document.activeElement!==c){if(c.tabIndex<0)c.tabIndex=0;c.focus({preventScroll:true});}};
  const is3d=view==='network'?net3d:view==='dc'?three:false;if(!is3d)return;
  const t=window.setTimeout(()=>grab(document.querySelector('main.builder .scene canvas, main.builder canvas')),350);
  const over=(e:PointerEvent)=>{const c=e.target as Element|null;if(c?.tagName==='CANVAS'&&c.closest('main.builder'))grab(c);};
  window.addEventListener('pointerover',over,true);return()=>{window.clearTimeout(t);window.removeEventListener('pointerover',over,true);};
 },[view,net3d,three]);
 /* v43 QA P2-15: cards that float over the map (coach, live guide) stack above the device tray on narrow screens */
 const trayObs=useRef<{tr:HTMLElement|null;rail:HTMLElement|null;ro:ResizeObserver}|null>(null);
 useEffect(()=>{const m=document.querySelector('main.builder') as HTMLElement|null,tr=document.querySelector('main.builder .device-tray') as HTMLElement|null;if(!m)return;
  const rail=document.querySelector('main.builder .tool-rail') as HTMLElement|null;
  const measure=()=>{m.style.setProperty('--atlas-tray-h',tr?`${Math.round(tr.getBoundingClientRect().height)}px`:'0px');
   /* a horizontal rail (phone) that sits just above the tray also has to be cleared */
   let rh=0;if(rail&&tr){const r=rail.getBoundingClientRect(),t=tr.getBoundingClientRect();if(r.width>r.height*2&&r.bottom<=t.top+4&&t.top-r.bottom<80)rh=Math.round(t.top-r.top);}m.style.setProperty('--atlas-rail-h',`${rh}px`);};
  /* the observer reports the first size and every later one after layout; measuring here, in every commit, forced a layout of the whole map each time (300 ms on 2,000 devices) */
  const c=trayObs.current;if(c&&c.tr===tr&&c.rail===rail)return;c?.ro.disconnect();const ro=new ResizeObserver(measure);if(tr)ro.observe(tr);if(rail)ro.observe(rail);trayObs.current={tr,rail,ro};if(!tr&&!rail)measure();
 });
 useEffect(()=>()=>{trayObs.current?.ro.disconnect();trayObs.current=null;},[]);
 const dockSaved:{open:boolean;tab:DockTab;min?:boolean;/** a narrow window: the bar comes with the width, unless the learner had closed it */away?:boolean}=resume?restoredDock({open:resume.dockOpen,tab:resume.dockTab}):(()=>{let j:{open?:boolean;tab?:DockTab;v?:number}|null=null;try{j=JSON.parse(localStorage.getItem('atlas.dock.open')??'null');}catch{/* private mode */}
  /* v77: the CLI bar is pinned at the bottom from the first visit. Phones keep the full-screen CLI sheet and no bar */
  const d=savedDock(j),r=restoredDock({open:d.open,tab:d.tab as DockTab,min:d.min});const wide=typeof window==='undefined'||!window.matchMedia||window.matchMedia('(min-width: 601px)').matches;return !wide&&(r.min||r.tab==='console'&&readCliPlace()==='bottom')?{open:false,tab:'console',min:true,away:r.open}:r;})(),dockMin0=useRef(Boolean(dockSaved.min)||(dockSaved.tab==='console'&&!resume?.cliSt?.dev)); /* task 0: a dock saved on Test & tools comes back closed (the instrument isn't saved) */
 const [dockOpen,setDockOpen]=useState(()=>dockSaved.open),[dockTab,setDockTab]=useState<DockTab>(()=>dockSaved.tab),[dockH,setDockH]=useState(()=>{try{const raw=Number(localStorage.getItem('atlas.dock.h')),v=!raw||raw===300?dockStartHeight(window.innerHeight):raw;/* 300 was the default before v77, saved for everyone */return Math.max(120,Math.min(v,Math.round(Math.min(window.innerHeight*.5,window.innerHeight-360))));}catch{return 300;}}); /* a saved height that no longer fits this window is clamped */
 useEffect(()=>{if(window.matchMedia?.('(max-width: 600px)').matches)return;/* a narrow window's dock is not the wide window's choice */try{localStorage.setItem('atlas.dock.open',JSON.stringify({open:dockOpen,tab:dockTab,v:2}));}catch{/* private mode */}},[dockOpen,dockTab]);
 useEffect(()=>{try{if(dockH===dockStartHeight(window.innerHeight))localStorage.removeItem('atlas.dock.h');/* the default follows the window */else localStorage.setItem('atlas.dock.h',String(Math.round(dockH)));}catch{/* private mode */}},[dockH]);
 const [dockRestore,setDockRestore]=useState(0),[dockMinimize,setDockMinimize]=useState(0),[guideCollapse,setGuideCollapse]=useState(0),[missionFolded,setMissionFolded]=useState(false),[tucked,setTucked]=useState<TuckedPanel|null>(null); /* bump to minimize floating dock / collapse guides without cancelling */
 /* v49: opening the dock for a tab (Simulation…) un-minimizes it and opens it at most 40 % of the window when docked */
 const openDock=(t:DockTab)=>{bringDockFront();setDockTab(t);setDockOpen(true);setDockRestore(x=>x+1);if(t==='sim'){const stg=document.querySelector('main.builder .stage-fill')?.getBoundingClientRect().height,dk=document.querySelector<HTMLElement>('main.builder .bottom-dock:not(.dock-floating)')?.getBoundingClientRect().height??0,col=stg!==undefined?stg+dk:window.innerHeight-150;setDockH(h=>Math.min(h,Math.round(window.innerHeight*.4),Math.round(col*.5)-4));} /* the stage (2D or 3D) keeps at least half of its column */};
 useEffect(()=>{const k=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='j'){e.preventDefault();toggleDockRef.current();}};window.addEventListener('keydown',k);return ()=>window.removeEventListener('keydown',k);},[]);
 /* ── v77: the CLI at the bottom (rules in ui/cliDock.ts) ── */
 const [dockMode,setDockMode]=useState<DockMode>(dockMin0.current?'minimized':'docked'),dockShown=dockOpen&&dockMode!=='minimized',[dockStow,setDockStow]=useState(0),stowDock=()=>{dockMin0.current=true;/* also when the dock is not there to hear it: leaving for the Project Studio, the hardware view */setDockStow(n=>n+1);};
 const toggleDock=()=>{if(dockShown)stowDock();else{setDockOpen(true);setDockRestore(x=>x+1);}},toggleDockRef=useRef(toggleDock);toggleDockRef.current=toggleDock;
 const [cliPlace,setCliPlace]=useState<CliPlace>(readCliPlace),[cliClick,setCliClick]=useState(readCliClick),[cliFocus,setCliFocus]=useState(0);
 const [cliSt,setCliSt]=useState<{gen:number;tabs:CliTab[];dev?:string}>(()=>resume?.cliSt??{gen:boardGen,tabs:[]});
 /* devices of an earlier lab, or deleted ones, never keep a tab */
 const cliTabs=cliSt.gen===boardGen?pruneTabs(cliSt.tabs,id=>cliKindOf(at(board,id))):[],cliDevId=cliSt.gen!==boardGen?undefined:cliTabs.some(t=>t.id===cliSt.dev)?cliSt.dev:cliTabs[cliTabs.length-1]?.id;
 /** a device whose CLI was used before keeps its tab when it is shown again */
 const usedBefore=(id:string)=>Boolean(readCliState(id)?.history.length||readHostPrompt(id)?.hist.length);
 const putCli=(id:string,keep:boolean)=>setCliSt({gen:boardGen,tabs:showTab(cliTabs,id,keep||usedBefore(id)),dev:id});
 /** the CLI of this device at the bottom. `typing`: opened on purpose, so it takes the keyboard and its tab stays */
 function showCli(id:string,typing=true){putCli(id,typing);setDockTab('console');setDockOpen(true);setDockRestore(x=>x+1);if(typing)setCliFocus(n=>n+1);}
 /** "Move the CLI": bottom of the screen, or the Configure panel with a second console in the dock (the arrangement before v77) */
 function moveCli(p:CliPlace){const id=cliDevId??pick,dv=at(board,id);writeCliPlace(p);setCliPlace(p);
  {const h=id?readHostPrompt(id):undefined;if(h)writeHostPrompt(id!,p==='side'?{...h,cmd:h.dockCmd??''}:{...h,dockCmd:h.cmd},boardGeneration());} /* a computer's half-typed line moves along */
  if(p==='side'){stowDock();if(dv){select(dv.id);setFocus({kind:'device',id:dv.id});if(cliKindOf(dv)==='host'){setLiveOpen(false);setInspTab('desktop');}else setLiveOpen(true);revealInspector();}note('The CLI opens in the panel on the right. View ▸ CLI ▸ At the bottom brings it back.');}
  else{setLiveOpen(false);const d2=at(board,pick)??dv;if(d2&&cliKindOf(d2)!=='none')showCli(d2.id);}}
 /* A plain click on a device opens its CLI: decided once the pointer is up without dragging and no second click followed, because the
    panel opening moves the map and a double-click (the 3D hardware view) must still land on the same device. */
 const gest=useRef({down:false,moved:false,x:0,y:0}),cliArm=useRef(''),cliTimer=useRef(0),cliFire=useRef<(id:string)=>void>(()=>{});
 const armCli=(id:string)=>{cliArm.current=id;if(!gest.current.down)settleCli();};
 const settleCli=()=>{const id=cliArm.current;cliArm.current='';if(!id||gest.current.moved)return;window.clearTimeout(cliTimer.current);cliTimer.current=window.setTimeout(()=>cliFire.current(id),320);};
 const settleCliRef=useRef(settleCli);settleCliRef.current=settleCli;
 useEffect(()=>{const g=gest.current,dn=(e:PointerEvent)=>{window.clearTimeout(cliTimer.current);cliArm.current='';g.down=true;g.moved=e.button!==0||e.shiftKey||e.ctrlKey||e.metaKey;g.x=e.clientX;g.y=e.clientY;},mv=(e:PointerEvent)=>{if(g.down&&Math.hypot(e.clientX-g.x,e.clientY-g.y)>6)g.moved=true;},up=()=>{g.down=false;settleCliRef.current();},off=()=>{g.down=false;cliArm.current='';},kd=()=>{if(!g.down)g.moved=false;}; /* a key starts afresh: the drag before it is over */
  window.addEventListener('keydown',kd,true);
  window.addEventListener('pointerdown',dn,true);window.addEventListener('pointermove',mv,true);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',off);
  return()=>{window.clearTimeout(cliTimer.current);window.removeEventListener('keydown',kd,true);window.removeEventListener('pointerdown',dn,true);window.removeEventListener('pointermove',mv,true);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',off);};},[]);
 /** v36: field instruments (hardware agent's INSTRUMENTS) in the dock's "Test & tools" tab, one at a time; the selected cable / port pre-fills */
 const cableMediaOf=(c:Cable):'copper'|'fiber'=>c.media==='fiber'||/^(om\d|os\d|mpo|smf|mmf|lc|sc|fiber|fibre)/i.test(String(c.type??''))?'fiber':'copper';
 function openInstrument(id:string,cableId?:string,endpoint?:Endpoint){setInstr(v=>({id,cableId,endpoint,n:(v?.n??0)+1}));openDock('tools');}
 const instrumentItems=(media?:'copper'|'fiber',cableId?:string,endpoint?:Endpoint):MenuItem[]=>INSTRUMENTS.filter(t=>!media||t.media===media||t.media==='any').map(t=>({label:t.title,run:()=>openInstrument(t.id,cableId,endpoint)}));
 const [netEvents,setNetEvents]=useState<NetEvent[]>([]),evSeq=useRef(1),evSeen=useRef(new Map<string,number>()),evLinks=useRef<Set<string>|null>(null),[evUnread,setEvUnread]=useState(0);
 const [scenarios,setScenarios]=useState<Scenario[]>(resume?.scenarios??[{id:'s0',name:'Scenario 0'}]),[scenario,setScenario]=useState(resume?.scenario??'s0'),scenarioPdus=useRef(resume?.scenarioPdus??new Map<string,PduRecord[]>());
 const [complexPdu,setComplexPdu]=useState<Partial<ComplexSpec>|null>(null),periodicTimers=useRef(new Map<number,number>());
 const simStart=useRef(Date.now());

 const [autoCable,setAutoCable]=useState<Endpoint|null|undefined>(undefined);
 const [exState,setExStateRaw]=useState<ExerciseState|null>(loadExerciseState),[guideOpen,setGuideOpen]=useState<boolean>(()=>exState?.fresh?false:resume?.guideOpen??Boolean(exState?.open));
 const setExState=(s:ExerciseState|null)=>{setExStateRaw(s);saveExerciseState(s);};
 const [noticeStale,setNoticeStale]=useState(false),[noticeOpen,setNoticeOpen]=useState(false);
 // v33 (B15): a long status message is shown in full in a toast for 6 s; the status line keeps the short form
 const [noticeToast,setNoticeToast]=useState('');
 const [levelCard,setLevelCard]=useState<CompletionCard|null>(null); // v37: the end-of-level moment (what you did + Next level ▸)
 const [moveUndo,setMoveUndo]=useState<{n:number;label:string}|null>(null);
 useEffect(()=>{if(!moveUndo)return;const t=window.setTimeout(()=>whenSettled(()=>setMoveUndo(null)),6000);return()=>window.clearTimeout(t);},[moveUndo]); // eslint-disable-line react-hooks/exhaustive-deps
 // v34: notification centre — the last 50 status messages, newest first (the status line keeps showing the newest)
 const [notes50,setNotes50]=useState<{t:number;text:string}[]>([]),[bellOpen,setBellOpen]=useState(false),[bellUnread,setBellUnread]=useState(0);
 useEffect(()=>{if(!notice)return;setNotes50(v=>v[0]?.text===notice?v:[{t:Date.now(),text:notice},...v].slice(0,50));if(!bellOpen)setBellUnread(n=>Math.min(99,n+1));
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[notice]);
 useEffect(()=>{const f=()=>openProcedures();window.addEventListener('atlas:open-procedures',f);return()=>window.removeEventListener('atlas:open-procedures',f);});
 useEffect(()=>{const f=()=>setSettingsOpen(true);window.addEventListener('atlas:open-settings',f);return()=>window.removeEventListener('atlas:open-settings',f);},[]);
 const pendingActivity=useRef<import('./learn/activity').Activity|null|undefined>(undefined);
 const [instr,setInstr]=useState<{id:string;cableId?:string;endpoint?:Endpoint;n:number}|null>(null);
 const [activityView,setActivityView]=useState(false),[activityAuthor,setActivityAuthor]=useState(false),[settingsOpen,setSettingsOpen]=useState(false),[ptOn,setPtOn]=useState(()=>{try{return PT_FILES_SETTING.get();}catch{return false;}}),[ptAsk,setPtAsk]=useState(false);
 const rebaseExport=useRef(false);
 useLayoutEffect(()=>{if(rebaseExport.current&&!layoutTw.current){rebaseExport.current=false;exportedBoard.current=board;}});
 const exportedBoard=useRef<Board|null>(resume?.exportedBoard??null),[unsavedOpen,setUnsavedOpen]=useState(false);
 useEffect(()=>{setNoticeStale(false);setNoticeOpen(false);const tm=window.setTimeout(()=>whenSettled(()=>setNoticeStale(true)),8000);let t2=0;if(notice&&notice.length>72){setNoticeToast(notice);t2=window.setTimeout(()=>whenSettled(()=>setNoticeToast('')),6000);}else setNoticeToast('');return()=>{window.clearTimeout(tm);window.clearTimeout(t2);};},[notice]);
 const [dcSide,setDcSide]=useState<'front'|'rear'>(resume?.dcSide??'front'),[wideDock,setWideDock]=useState(false);
 /* v38: workspace layout — tray, tool rail and the configure window dock to an edge or float (src/ui/layout) */
 const [ws,setWsRaw]=useState<WorkspaceLayout>(()=>resume?.ws??loadLayout()),wsLayer=useRef<HTMLDivElement>(null),[wsLayerOn,setWsLayerOn]=useState(false);
 const [desk,setDesk]=useState(()=>typeof window==='undefined'||!window.matchMedia||window.matchMedia('(min-width: 601px)').matches);
 useEffect(()=>{const m=window.matchMedia?.('(min-width: 601px)');if(!m)return;const f=()=>setDesk(m.matches);m.addEventListener?.('change',f);return()=>m.removeEventListener?.('change',f);},[]);
 /* a window narrowed to phone size: the CLI there is the full-screen sheet, so its bar goes, and comes back with the width (View ▸ Bottom dock still opens every tab on a phone) */
 const deskWas=useRef(desk),barAway=useRef(!desk&&Boolean(dockSaved.away)&&!resume);
 useEffect(()=>{if(deskWas.current===desk)return;deskWas.current=desk;if(!desk){if(dockOpen&&dockTab==='console'&&cliPlace==='bottom'){barAway.current=true;setDockOpen(false);}}else if(barAway.current){barAway.current=false;setDockOpen(true);}},[desk]); // eslint-disable-line react-hooks/exhaustive-deps
 useLayoutEffect(()=>{setWsLayerOn(Boolean(wsLayer.current));const st=wsLayer.current?.parentElement,hud=st?.querySelector<HTMLElement>(':scope > .v31-hud, :scope > .lab-hud-top');if(st&&hud){const t=hud.offsetTop+hud.offsetHeight+'px';if(st.style.getPropertyValue('--ws-top')!==t)st.style.setProperty('--ws-top',t);}});
 // the configure window remembers its floating rect per workspace view (network map / data center)
 const wsView=view;useEffect(()=>{const r=ws.inspectorFloat?.[wsView];if(r&&ws.inspector.mode==='float'&&(r.x!==ws.inspector.float.x||r.y!==ws.inspector.float.y||r.w!==ws.inspector.float.w||r.h!==ws.inspector.float.h))setWs(l=>({...l,inspector:{...l.inspector,float:r}}));},[wsView]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(ws.inspector.mode!=='float')return;const cur=ws.inspectorFloat?.[wsView];const f=ws.inspector.float;if(cur&&cur.x===f.x&&cur.y===f.y&&cur.w===f.w&&cur.h===f.h)return;setWs(l=>({...l,inspectorFloat:{...l.inspectorFloat,[wsView]:l.inspector.float}}));},[ws.inspector.float,ws.inspector.mode]); // eslint-disable-line react-hooks/exhaustive-deps
 const setWs=useCallback((f:(l:WorkspaceLayout)=>WorkspaceLayout)=>setWsRaw(l=>{const n=f(l);if(n===l)return l;saveLayout(n);return n;}),[]);
 const panelEls=useRef<Record<PanelId,HTMLElement|null>>({tray:null,rail:null,inspector:null});
 /* the panel chrome's own moves and resizes of the tray count as the learner placing it; Pin / double-click docks it at the
    home for the window's current width */
 const wsApi:LayoutApi=useMemo(()=>({layout:ws,set:f=>setWs(l=>{const n=f(l);return n!==l&&n.tray!==l.tray&&!n.trayPlaced?{...n,trayPlaced:true}:n;}),reset:()=>setWs(()=>defaultLayout()),layer:()=>wsLayer.current,home:{get tray(){return trayHome();},rail:'left',inspector:'right'}}),[ws,setWs]);
 // until the learner places the tray, it follows the window: left on a wide desktop, along the bottom on a narrower one
 useEffect(()=>{if(ws.trayPlaced)return;const f=()=>{const d=defaultLayout().tray;setWsRaw(l=>l.trayPlaced||(l.tray.edge===d.edge&&l.tray.size===d.size&&l.tray.mode===d.mode)?l:{...l,tray:{...d,collapsed:l.tray.collapsed}});};f();window.addEventListener('resize',f);return()=>window.removeEventListener('resize',f);},[ws.trayPlaced]);
 type Ctx={x:number;y:number;kind:'device'|'port'|'cable'|'canvas';id?:string;port?:string;pt?:{x:number;y:number}};
 const [cableMode,setCableMode]=useState<CableColorMode>(()=>{try{const v=localStorage.getItem('network-atlas-cable-mode');return v==='vlan'||v==='subnet'||v==='vrf'||v==='speed'||v==='status'?v:'type';}catch{return 'type';}}),[showLegend,setShowLegend]=useState(true),[roleTint,setRoleTint]=useState(true);
 useEffect(()=>{try{localStorage.setItem('network-atlas-cable-mode',cableMode);}catch{/* */}},[cableMode]);
 const [level,setLevelRaw]=useState<'beginner'|'intermediate'|'expert'>(()=>{try{const v=resume?.level??localStorage.getItem('network-atlas-level');return v==='intermediate'||v==='expert'?v:'beginner';}catch{return 'beginner';}});
 /* v40 first-day experience: start-screen answer, disclosure tier, first run, ladder; learn's Day-one / Protocol Lab homes */
 const ob=useOnboarding();
 const worldReturnNow=useSyncExternalStore(worldReturn.subscribe,worldReturn.get);
 /* v44: entering a site from the city — the site's 2D frame takes the shared view-transition name in the same commit as the
    page change, so the city footprint (named atlas-site by the world view) morphs into it; cleared once the move is over */
 useLayoutEffect(()=>{const r=worldReturnNow as (undefined|{at?:number;site?:string;siteId?:string});if(!r||worldMode||Date.now()-(r.at??0)>1500)return;
  const sid=r.siteId??r.site;const el=(sid?document.querySelector(`[data-site-frame="${CSS.escape(String(sid))}"]`):document.querySelector('[data-site-frame]')) as HTMLElement|SVGElement|null;
  if(!el)return;el.style.viewTransitionName='atlas-site';const t=window.setTimeout(()=>{el.style.viewTransitionName='';},1200);return()=>{window.clearTimeout(t);el.style.viewTransitionName='';};
 },[worldReturnNow,worldMode]);
 const [learnHost,setLearnHostRaw]=useState<null|'path'|'protolab'|'academy'|'handbook'|'drills'|'coach'>(null),[hbCard,setHbCard]=useState<string|undefined>(),[pingedOk,setPingedOk]=useState(false);
 const [labEntry,setLabEntry]=useState<{scenario?:string;run:number}>({run:0});
 const [drillEntry,setDrillEntry]=useState<{deck?:DrillDeckId;run:number}>({run:0});
 const [acadEntry,setAcadEntry]=useState<{ticket?:string;run:number}>({run:0});
 const [coachEntry,setCoachEntry]=useState<{tab:'ask'|'ccna';query?:string;run:number}>({tab:'ask',run:0});
 const currentPanel=useRef(onPanel);currentPanel.current=onPanel;
 const setLearnHost=(host:typeof learnHost,arg?:string,coachQuery?:string)=>{withViewTransition(()=>{if(host==='protolab')setLabEntry(v=>({scenario:arg,run:v.run+1}));if(host==='drills')setDrillEntry(v=>({deck:arg as DrillDeckId|undefined,run:v.run+1}));if(host==='academy')setAcadEntry(v=>({ticket:arg,run:v.run+1}));if(host==='coach')setCoachEntry(v=>({tab:arg==='ccna'?'ccna':'ask',query:coachQuery,run:v.run+1}));setLearnHostRaw(host);currentPanel.current?.(host==='coach'&&arg==='ccna'?'ccna':host);},{kind:'screen'});};
 // Traversal restores the panel without replaying a lab launch or pushing another history entry.
 useLayoutEffect(()=>{
  if(panel){setChassisOpen(false);setLearnHostRaw(panel==='ccna'?'coach':panel);
   if(panel==='coach'||panel==='ccna')setCoachEntry(old=>old.tab===(panel==='ccna'?'ccna':'ask')?old:{tab:panel==='ccna'?'ccna':'ask',run:old.run+1});
  }else setLearnHostRaw(null);
 },[panel]);
 const [checkOpen,setCheckOpen]=useState(false),[checkToken,setCheckToken]=useState(0);const checkOpenRef=useRef(false);checkOpenRef.current=checkOpen;
 /* v41: the Check panel's current path for the 3D scenes (hardware's checkPath prop): the path's cables + the failing one */
 const checkPath3d=useMemo(()=>{if(!checkOpen||!hops.length)return null;const fail=hops.find(h=>!h.ok)?.cable;return {cables:hops.map(h=>h.cable),...(fail?{fail}:{})};},[checkOpen,hops]);
 const openCheck=()=>{setCheckOpen(true);setCheckToken(t=>t+1);};
 const experienceSeen=useRef(resume?.experience);
 useEffect(()=>{if(ob.experience&&ob.experience!==experienceSeen.current)setLevelRaw(LEVEL_OF[ob.experience]);experienceSeen.current=ob.experience;},[ob.experience]);
 const setLevel=(v:'beginner'|'intermediate'|'expert')=>{setLevelRaw(v);try{localStorage.setItem('network-atlas-level',v);}catch{/* */}note(`Learning level: ${v}. ${v==='beginner'?'More explanations and one-click help.':v==='intermediate'?'Shorter explanations; CLI first.':'Minimal hints — you drive.'}`);};
 const [adviceDone,setAdviceDone]=useState<Set<string>>(()=>{try{return new Set(JSON.parse(sessionStorage.getItem('atlas-advice-done')||'[]'));}catch{return new Set();}});
 const dismissAdvice=(id:string)=>setAdviceDone(s=>{const n=new Set(s);n.add(id);try{sessionStorage.setItem('atlas-advice-done',JSON.stringify([...n].slice(-300)));}catch{/* */}return n;});
 const [teach,setTeach]=useState<{card:TeachingCard;n:number;quiz:boolean}|null>(null),teachN=useRef(0),teachSeen=useRef(new Map<string,number>()),prevBoard=useRef(board);
 const [tourOpen,setTourOpen]=useState(()=>{try{return !resume&&!localStorage.getItem('network-atlas-tour-done')&&!(navigator as {webdriver?:boolean}).webdriver&&!localStorage.getItem('network-atlas-builder-v1');}catch{return false;}});
 const closeTour=()=>{setTourOpen(false);try{localStorage.setItem('network-atlas-tour-done','1');}catch{/* */}};
 const [welcome,setWelcome]=useState<UiMemory|null>(()=>{if(resume)return null;const m=loadUi();return m&&Date.now()-m.at>120000&&!loadExerciseState()?.fresh?m:null;});
 const [quizSeed]=useState(()=>Date.now()%997);
 const [failOpen,setFailOpen]=useState(false),[unifiFor,setUnifiFor]=useState<string|null>(null),[unifiStandalone,setUnifiStandalone]=useState(false);
 const [howtoOpen,setHowtoOpen]=useState(false);
 /* v46 Mission Guide (learn): one calm guide surface for difficult setups */
 const [missionRef,setMissionRef]=useState<{id:string;title?:string;vendor?:string}|null>(resume?.missionRef??null),[cliErrs,setCliErrs]=useState(0);
 useEffect(()=>{const f=()=>setCliErrs(n=>n+1);window.addEventListener('atlas:cli-error',f);return()=>window.removeEventListener('atlas:cli-error',f);},[]);
 /* v46 calm mode (default on): each message said once, secondary chrome recedes; View ▸ Calm mode */
 const [calm,setCalmRaw]=useState(()=>{try{return localStorage.getItem('atlas.calm')!=='0';}catch{return true;}});const setCalm=(v:boolean)=>{setCalmRaw(v);try{localStorage.setItem('atlas.calm',v?'1':'0');}catch{/* */}};const [whyAll,setWhyAll]=useState(false);
 const escPanels=useRef({howto:false,learn:false});escPanels.current={howto:howtoOpen,learn:Boolean(learnHost)&&learnHost!=='academy'}; /* a running ticket is work in progress: Esc never throws it away */
 /* v44 QA P1-4 (one learning panel at a time) is now part of the one-at-a-time rule below (panelFlags howto / learn) */
 /* v39: the logical Diagram view (network workspace) */
 const [diagramOn,setDiagramOn]=useState(()=>{if(resume)return resume.diagramOn;try{return localStorage.getItem('atlas.view.diagram')==='1';}catch{return false;}});
 useEffect(()=>{try{localStorage.setItem('atlas.view.diagram',diagramOn?'1':'0');}catch{/* private mode */}},[diagramOn]);
 /* v38: the unified guide panel (GuidePanel2) runs how-to and data-center guides; dcShow drives DcFloor for "Show me" */
 const [howto,setHowto]=useState<HowTo|null>(resume?.howto??null),[dcShow,setDcShow]=useState<{mode?:'design'|'monitor'|'bringup';view?:'2d'|'3d';focus?:DcFocus;n:number}|null>(null);
 const [aiOpen,setAiOpen]=useState(false),[careerOpen,setCareerOpenRaw]=useState(Boolean(career)),[quizFor,setQuizFor]=useState<CareerLevelId|null>(null);
 const quizQs=useMemo(()=>quizFor?levelQuiz(quizFor,quizSeed):[],[quizFor,quizSeed]);
 useLayoutEffect(()=>{if(career)setChassisOpen(false);setCareerOpenRaw(Boolean(career));},[career]);
 // Career: when the active level's objectives all pass on the board, record it (badge + unlock next level).
 useEffect(()=>{const cp=progress as CareerProgress;const lv=nextLevelOf(cp);if(!lv||!cp.career?.levels?.[lv.id]?.startedAt)return;const h=window.setTimeout(()=>{try{const st=levelStatus(board,rt,lv.id);if(!st.complete)return;const ga=buildGuide?{...guideAssist.current,verified:(()=>{try{return guideVerified(board,buildGuide.steps).ok;}catch{return undefined;}})()}:undefined; /* assisted steps + the guide's verify checks decide badge vs guided / not yet complete */setProgressRaw(cur=>{const n=recordLevel(cur as CareerProgress,st,ga??{}) as Progress;saveProgress(n);return n;});{const done=recordLevel(cp,st,ga??{}) as CareerProgress;const card=completionCard(done,lv.id);note(card.title);setLevelCard(card);}}catch{/* ignore */}},900);return()=>window.clearTimeout(h);},[board]);
 const [buildGuide,setGuide]=useState<{title:string;steps:BuildStep[]}|null>(resume?.buildGuide??null),[lastGuide,setLastGuide]=useState<{title:string;steps:BuildStep[]}|null>(resume?.lastGuide??null);
 useEffect(()=>{if(buildGuide)setLastGuide(buildGuide);},[buildGuide]);
 const [dcFloor,setDcFloor]=useState(resume?.dcFloor??false),[pathFrom,setPathFrom]=useState<string|null>(null);
 // v39 (B-5): opening the floor plan is a view change — no site is created until the user builds or adopts on the setup form
 const [worldArrival,setWorldArrival]=useState<WorkspaceArrival|null>(null),[worldPlace,setWorldPlace]=useState<WorkspaceArrival|null>(resume?.worldPlace??null),[dcSitePick,setDcSitePick]=useState<string|undefined>(resume?.dcSitePick),[worldIn3D,setWorldIn3D]=useState(resume?.worldIn3D??false);
 const dcSiteId=(board.sites?.find(s=>s.kind==='datacenter'&&s.id===dcSitePick)??board.sites?.find(s=>s.kind==='datacenter'))?.id,dcFloorId=dcSiteId??'dc-site',floorMode=worldMode||(view==='dc'&&dcFloor);
 function openDcFloor(){/* v39: view only — DcFloor's setup form creates the site on Build / Adopt */}
 const cliBottom=cliPlace==='bottom'&&desk&&!(view==='dc'&&dcFloor); /* phones keep the full-screen CLI sheet; the DC floor plan has no bottom dock */
 const [diffFor,setDiffFor]=useState<string>(''),[portSel,setPortSel]=useState<string[]>(resume?.portSel??[]),shiftRef=useRef(false);
 const [anatomyOpen,setAnatomyOpen]=useState(true),[osiOpen,setOsiOpen]=useState<{from?:string;to?:string}|null>(null),[exportOpen,setExportOpen]=useState(false),[booting,setBooting]=useState<Record<string,number>>({});
 const [exZoom,setExZoom]=useState(false),[exTask,setExTask]=useState<ExerciseTask|null>(null),[labels3d,setLabels3d]=useState(true),[xray,setXray]=useState(false);
 const [progress,setProgressRaw]=useState<Progress>(()=>resume?.progress??loadProgress()),[assistTab,setAssistTab]=useState<AssistantTab|undefined>();
 const recordProgress=(id:string,p:{best:number;completed:boolean;hintsUsed:number;answersShown:number;timeS:number})=>setProgressRaw(cur=>{const next=recordExerciseProgress(cur,id,p);saveProgress(next);return next;});
 const [plannerOpen,setPlannerOpen]=useState(false),[guideHidden,setGuideHidden]=useState(resume?.guideHidden??false),[explain,setExplain]=useState<{kind:'port';e:Endpoint}|{kind:'cable';id:string}|null>(null);
 const [ctx,setCtx]=useState<Ctx|null>(null),[tipsHidden,setTipsHidden]=useState(false),fileRef=useRef<HTMLInputElement>(null);
 const [projectsOpen,setProjectsOpen]=useState(false),[feedbackOpen,setFeedbackOpen]=useState(false);
 const [projectId,setProjectId]=useState<string|undefined>(resume?.projectId),[projectName,setProjectName]=useState(resume?.projectName??'My Network'),[projectNotes,setProjectNotes]=useState(resume?.projectNotes??'');
 const recentProjects=useRecentProjects();
 useEffect(()=>{
  if(!projectId)return;
  const hit=recentProjects.find(p=>p.id===projectId);
  if(!hit)setProjectId(undefined);
  else if(hit.name!==projectName)setProjectName(hit.name);
 },[recentProjects,projectId,projectName]);
 const [trafficOpen,setTrafficOpen]=useState(false),[flows,setFlows]=useState<Flow[]>(()=>resume?.flows??loadFlows()),[trafficOn,setTrafficOn]=useState(resume?.trafficOn??false);
 useEffect(()=>{try{localStorage.setItem(FLOWS_KEY,JSON.stringify(flows));}catch{/* full */}},[flows]);
 const liveFlows=useMemo(()=>flows.filter(f=>board.devices.some(d=>d.id===f.src)&&(board.devices.some(d=>d.id===f.dst)||/^\d+\.\d+\.\d+\.\d+$/.test(f.dst))),[flows,board.devices]);
 // v36: the network engine runs in a Web Worker (sync fallback): the board is mirrored by patches; analysis, traffic,
 // capacity and per-port states come back versioned — the UI thread never runs them. CLI and interactive rt.* stay sync.
 const engine=useMemo(()=>createEngineClient(),[]);useEffect(()=>()=>engine.dispose(),[engine]);
 if(typeof window!=='undefined')(window as unknown as {__atlasEngine?:typeof engine}).__atlasEngine=engine; // perf probes / tests
 /** run a job at the latest board revision; a newer revision voids it, so retry (up to 4×) until an answer for the current board */
 const engineJob=useCallback(<T,>(run:()=>Promise<T|undefined>,b:()=>Board,tries=4):Promise<T|undefined>=>{engine.update(b());return run().then(r=>r!==undefined||tries<=1?r:engineJob(run,b,tries-1));},[engine]);
 const [traffic,setTrafficRes]=useState<TrafficResult|null>(null);
 useEffect(()=>{if(!trafficOn||!liveFlows.length){setTrafficRes(null);return;}let alive=true;
  engineJob(()=>engine.traffic(liveFlows),()=>latestBoard.current).then(r=>{if(alive&&r)whenSettled(()=>setTrafficRes(r.value));}).catch(()=>{if(alive)setTrafficRes(null);});
  return()=>{alive=false;};},[trafficOn,liveFlows,board,engine,engineJob]);
 useEffect(()=>{setTrafficSnapshot(traffic);},[traffic]);
 const selActsRef=useRef<{del:()=>boolean;all:()=>void;copy:()=>boolean;paste:()=>void;dup:()=>void}>({del:()=>false,all:()=>{},copy:()=>false,paste:()=>{},dup:()=>{}});
 const tween=useRef(0),marqueeRef=useRef<{pid:number;x0:number;y0:number;op:'replace'|'add'|'sub'}|null>(null);
 const [dcDrag,setDcDrag]=useState<{id:string;x:number;y:number}|null>(null),[focus,setFocus]=useState<MapFocus|null>(resume?.focus??null),[wireDrag,setWireDrag]=useState<{from:Endpoint;x:number;y:number;type?:CableType;snapped?:boolean}|null>(null),[ghost,setGhost]=useState<{item:LibraryItem;x:number;y:number;sx?:number;sy?:number;kb?:boolean}|null>(null),[libOpen,setLibOpen]=useState(()=>typeof window==='undefined'||window.innerWidth>860),[libQuery,setLibQuery]=useState(''),[mapSize,setMapSize]=useState({w:1100,h:520});
 const wireRef=useRef<{from:Endpoint;pid:number;sx:number;sy:number;moved:boolean;busy:boolean;cable?:Cable;pulled?:boolean;origBoard?:Board;anchor?:Endpoint;type?:CableType;fromCableId?:string}|null>(null),paletteDrag=useRef<{item:LibraryItem;pid:number;sx:number;sy:number;moved:boolean}|null>(null),mapStage=useRef<HTMLDivElement>(null);
 const canvasRef=useRef<HTMLElement>(null),dockScroll=useRef<HTMLElement>(null),diagram=useRef<SVGSVGElement>(null),drag=useRef<{id:string;dev:string;pid:number;dx:number;dy:number;sx:number;sy:number;moved:boolean;group:{id:string;x:number;y:number}[];px:number;py:number;t0?:number;dense?:boolean}|null>(null),panDrag=useRef<{pid:number;sx:number;sy:number;cx:number;cy:number;moved:boolean;dx?:number;dy?:number;cam?:Cam;lx?:number;ly?:number}|null>(null),hoverTimer=useRef<number>(0),ticket=useRef(0);
 const d=at(board,pick),inspected=board.cables.find(c=>c.id===chosenCable),coach=hardwareCoach(board,d);
 const chain=d?stackChain(board,d.id):[];
 const connecting=tool==='cables'&&!chassisOpen&&tools;
 const fits=wireStart.port&&wireEnd.port?cableTypesForPair(board,wireStart,wireEnd):[];
 const cableType=fits.includes(preferredCable)?preferredCable:fits[0]??preferredCable;
 const mountTools=(worldMode?Boolean(focus):(tools||Boolean(focus)))&&!chassisOpen;
 /* v51: the right panel's collapsible sections start open while there is room for them (in order), so the panel's height is
    used; a section the learner closed stays closed */
 const userClosed=useRef(new Set<string>());
 useLayoutEffect(()=>{const form=dockScroll.current;if(!form||!mountTools)return; /* v51 QA P1-3: before the first paint — no closed→open flash */
  const keyOf=(d:HTMLDetailsElement)=>(d.querySelector('summary')?.textContent??'').replace(/·.*$/,'').trim();
  const onToggle=(e:Event)=>{const d=e.target as HTMLDetailsElement;if(d.tagName!=='DETAILS')return;if(d.dataset.autoOpen){delete d.dataset.autoOpen;return;}if(!d.open)userClosed.current.add(keyOf(d));else userClosed.current.delete(keyOf(d));};
  form.addEventListener('toggle',onToggle,true);
  const fill=()=>{const sc=(()=>{for(let e:HTMLElement|null=form;e;e=e.parentElement){const o=getComputedStyle(e).overflowY;if((o==='auto'||o==='scroll')&&e.clientHeight>0)return e;}return null;})();if(!sc)return;
   for(const d of [...form.querySelectorAll<HTMLDetailsElement>(':scope details:not([open])')]){if(d.parentElement?.closest('details'))continue;if(userClosed.current.has(keyOf(d)))continue;d.dataset.autoOpen='1';d.open=true;if(sc.scrollHeight>sc.clientHeight+1){d.open=false;delete d.dataset.autoOpen;break;}}};
  fill();return ()=>{form.removeEventListener('toggle',onToggle,true);};
 },[mountTools,tool,Boolean(focus),view,dcFloor,pick]);// eslint-disable-line react-hooks/exhaustive-deps

 // v32 perf: auto-save. Edits are saved as they land (several in one tick coalesce into one write); only a sustained
 // stream (more than 4 saves in a second — e.g. bulk scripted changes) is throttled to one write per 500 ms. Drags and
 // glides write the board once, on drop. Pending writes always flush on blur / tab hide / unload.
 const saveState=useRef({t:0,dirty:false,recent:[] as number[]}),latestBoard=useRef(board);latestBoard.current=board;
 const flushSave=useCallback(()=>{const st=saveState.current;window.clearTimeout(st.t);st.t=0;if(!st.dirty)return;st.dirty=false;const now=performance.now();st.recent=[...st.recent.filter(x=>now-x<1000),now];try{localStorage.setItem(STORE,serializeBoard(latestBoard.current));setSaved(true);}catch{setSaved(false);}},[]);
 useEffect(()=>{const st=saveState.current,now=performance.now();st.dirty=true;if(st.t)return;
  const hot=st.recent.filter(x=>now-x<1000).length>4;
  if(hot)st.t=window.setTimeout(flushSave,500);else flushSave();},[board,flushSave]);
 useEffect(()=>{const f=()=>flushSave(),v=()=>{if(document.visibilityState==='hidden')flushSave();},u=()=>window.setTimeout(flushSave,40); /* every user gesture (drop, click, key) ends with a save */
  window.addEventListener('beforeunload',f);window.addEventListener('blur',f);document.addEventListener('visibilitychange',v);window.addEventListener('pointerup',u,true);window.addEventListener('keyup',u,true);
  return()=>{window.removeEventListener('beforeunload',f);window.removeEventListener('blur',f);document.removeEventListener('visibilitychange',v);window.removeEventListener('pointerup',u,true);window.removeEventListener('keyup',u,true);f();};},[flushSave]);
 useEffect(()=>{
  const el=canvasRef.current;if(!el)return;
  const sync=()=>setStageWidth(el.clientWidth||1100);
  const ro=new ResizeObserver(sync);ro.observe(el);sync();
  return()=>ro.disconnect();
 },[]);
 useEffect(()=>()=>window.clearTimeout(hoverTimer.current),[]);
 useEffect(()=>{
  const el=diagram.current;if(!el)return;
  /* a panel beside the map closed: the wider map is drawn and fitted in this same frame, or its top devices are off it for a moment */
  let wasW=0;const sync=()=>{const w=el.clientWidth||1100,h=el.clientHeight||520,wide=wasW>0&&w-wasW>120;wasW=w;if(wide)flushSync(()=>setMapSize({w,h}));else setMapSize({w,h});};
  const ro=new ResizeObserver(sync);ro.observe(el);sync();
  return()=>ro.disconnect();
 },[viewProp,net3d,three,chassisOpen,tools,dcFloor]);
 const focusView=useRef(view);
 useEffect(()=>{if(focusView.current===view)return;focusView.current=view;if(!worldArrival||worldArrival.page!==(view==='dc'?'datacenter':'network'))setFocus(null);},[view]);
 useEffect(()=>{if(dockScroll.current)dockScroll.current.scrollTop=0;},[tool,liveOpen,view]);

 const clearHoverTimer=useCallback(()=>{if(hoverTimer.current){window.clearTimeout(hoverTimer.current);hoverTimer.current=0;}},[]);
 const scheduleHoverClose=useCallback(()=>{
  clearHoverTimer();
  hoverTimer.current=window.setTimeout(()=>setHover(null),2400);
 },[clearHoverTimer]);
 const dismissHoverNow=useCallback(()=>{clearHoverTimer();setHover(null);setHover3d(null);},[clearHoverTimer]);
 const openHover=useCallback((anchor:HoverAnchor)=>{
  if(drag.current||panDrag.current)return;
  if(!quickTools||connecting){setHover3d(anchor);return;}
  clearHoverTimer();
  setHover(anchor);
 },[clearHoverTimer,quickTools,connecting]);

 function anchorFromDom(id:string,targetEl:Element){
  const host=canvasRef.current;if(!host)return;
  const hr=host.getBoundingClientRect(),tr=targetEl.getBoundingClientRect();
  openHover({id,x:(tr.left+tr.right)/2-hr.left,y:(tr.top+tr.bottom)/2-hr.top,topEdge:tr.top-hr.top,bottomEdge:tr.bottom-hr.top});
 }

 // Undo/redo for every board change (coalesces rapid edits such as drags into one step).
 /** set by `replace`: the board change about to be recorded is another board, not an edit */
 const boardSwap=useRef(false);
 const hist=useRef<{past:HistEntry[];future:HistEntry[];last:Board;skip:boolean;orphan?:boolean}>(resume?.history??{past:[],future:[],last:board,skip:false});
 const [histTick,setHistTick]=useState(0),[historyOpen,setHistoryOpen]=useState(false);
 // v33 (B1): side panels are exclusive — opening one closes the others — and Escape closes the most recent one. Task 0 follow-up:
 // every panel is in the list (tool panels and learning panels), and frontFor (ui/contextSwitch.ts) says what goes and when a floating dock is minimized.
 const panelFlags:[string,boolean,()=>void][]=[['fail',failOpen,()=>setFailOpen(false)],['path',pathFrom!==null,()=>setPathFrom(null)],['planner',plannerOpen,()=>setPlannerOpen(false)],
  ['traffic',trafficOpen,()=>setTrafficOpen(false)],['osi',Boolean(osiOpen),()=>setOsiOpen(null)],['history',historyOpen,()=>setHistoryOpen(false)],['proc',Boolean(procOpen),()=>setProcOpen(null)],['ai',aiOpen,()=>setAiOpen(false)],['career',careerOpen,()=>setCareerOpen(false)],
  ['explain',Boolean(explain),()=>setExplain(null)],['inspect',Boolean(inspectId),()=>setInspectId('')],['unifi',Boolean(unifiFor),()=>setUnifiFor(null)],['howto',howtoOpen,()=>setHowtoOpen(false)],['learn',Boolean(learnHost),()=>setLearnHost(null)]];
 // v34: always-on network event log — new syslog lines from every device plus carrier up/down diffs, ring-buffered
 // (500), computed when the browser is idle after a board change (never on a drag frame)
 useEffect(()=>{let h=0;const tm=window.setTimeout(()=>{const run=()=>{const out:NetEvent[]=[],now=Date.now(),b=board;
   // rt.logs(board,id) refreshes the engine's view of this board first (rt.syslog alone returns the last computed ring)
   const rtl=rt as unknown as {logs?:(b:Board,d:string)=>string[];syslog?:(d:string)=>string[]},sys=rtl.logs?((id:string)=>rtl.logs!(b,id)):rtl.syslog;
   /* v43: the engine's typed, vendor-formatted event stream (rt.events) when it has one */
   const rte=(rt as unknown as {events?:(b:Board,d?:string)=>{id:string;t:number;device:string;port?:string;kind:string;severity:number;mnemonic:string;message:string;text:string}[]}).events;
   let typed=false;if(rte){try{const all=rte(b);typed=true;for(const e of all){if(evTyped.current.has(e.id))continue;evTyped.current.add(e.id);out.push({id:evSeq.current++,t:now,device:e.device,kind:KIND_OF[e.kind]??'OTHER',sev:e.severity,text:e.text,message:e.message,mnemonic:e.mnemonic,...(e.port?{port:e.port}:{})});}}catch{typed=false;}}
   if(sys&&!typed)for(const d of b.devices){if(d.kind==='patch'||isHost(d))continue;let lines:string[]=[];try{lines=sys(d.id)??[];}catch{continue;}const seen=evSeen.current.get(d.id)??0;
    if(lines.length<seen)evSeen.current.set(d.id,0);const fresh=lines.slice(Math.min(seen,lines.length));for(const l of fresh){const c=classifyLog(l);out.push({id:evSeq.current++,t:now,device:d.id,kind:c.kind,sev:c.sev,text:l.replace(/^\*?[A-Z][a-z]{2}\s+\d+\s+[\d:.]+:\s*/,'')});}evSeen.current.set(d.id,lines.length);
    // forward to every syslog collector this device logs to (`logging host <ip>`) that it can actually reach (UDP 514)
    for(const ip of fresh.length?(d.net?.services?.syslog?.hosts??[]):[]){const col=b.devices.find(x=>x.net?.services?.syslog?.server&&(()=>{try{return hostAddressOf(x).ip===ip;}catch{return false;}})());if(!col)continue;
     const key=`${d.id}>${col.id}@${logicV}`;let ok=rxReach.current.get(key);
     if(!ok){try{const rq=(rt as unknown as {request?:(b:Board,f:string,q:{app:string;target:string})=>{app?:{ok:boolean}}}).request;
       // a first send may only resolve ARP; like UDP syslog after ARP completes, the second one gets through
       ok=Boolean(rq?.(b,d.id,{app:'syslog',target:ip})?.app?.ok)||Boolean(rq?.(b,d.id,{app:'syslog',target:ip})?.app?.ok);}catch{ok=false;}if(ok)rxReach.current.set(key,ok);}
     if(ok)pushReceived(col.id,fresh.map(l=>({t:now,from:d.id,fromName:d.name,line:l})));}}
   const up=new Set(b.cables.filter(c=>{try{return carrier(b,c);}catch{return false;}}).map(c=>c.id));
   if(evLinks.current&&!typed){for(const c of b.cables){const was=evLinks.current.has(c.id),is=up.has(c.id);if(was!==is){const da=at(b,c.a.device),db=at(b,c.b.device);out.push({id:evSeq.current++,t:now,device:c.a.device,kind:'LINK',sev:is?5:3,text:`Link ${da?.name??''} ${da?realPortName(da,c.a.port):c.a.port} ↔ ${db?.name??''} ${db?realPortName(db,c.b.port):c.b.port} ${is?'up':'down'}`});}}}
   evLinks.current=up;
   if(out.length)whenSettled(()=>{setNetEvents(v=>[...v,...out].slice(-500));setEvUnread(n=>n+out.length);});};
  const ric=(window as unknown as {requestIdleCallback?:(f:()=>void,o?:{timeout:number})=>number}).requestIdleCallback;h=ric?ric(run,{timeout:800}):window.setTimeout(run,0);},300);
  return()=>window.clearTimeout(tm);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[board]);
 const rxReach=useRef(new Map<string,boolean>());
 const panelStack=useRef<string[]>([]),panelClose=useRef(new Map<string,()=>void>());
 for(const [k,,c] of panelFlags)panelClose.current.set(k,c);
 const panelSig=panelFlags.map(([k,o])=>o?k:'').join(',');
 /* a layout effect, so no frame ever shows the old panel over the new one */
 useLayoutEffect(()=>{const open=panelFlags.filter(([,o])=>o).map(([k])=>k),st=panelStack.current;
  const fresh=open.filter(k=>!st.includes(k));
  if(fresh.length){const top=fresh[fresh.length-1];const f=frontFor(top as FrontPanel,{dockOpen,dockMode:dockModeNow(),dockTab,simMode,fromDock:inDock.current});
   for(const k of open)if(k!==top&&f.close.includes(k as FrontPanel))panelClose.current.get(k)?.();if(f.minimizeDock)setDockMinimize(x=>x+1);panelStack.current=[top];}
  else panelStack.current=st.filter(k=>open.includes(k));
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[panelSig]);
 /* was the last click (or Enter / Space) inside the bottom dock? Working in the dock (its instrument picker, a panel opened from it) leaves it alone */
 const inDock=useRef(false);
 useEffect(()=>{const f=(e:Event)=>{if(e.type==='keydown'&&(e as KeyboardEvent).key!=='Enter'&&(e as KeyboardEvent).key!==' '){inDock.current=false;return;}inDock.current=e.target instanceof Element&&Boolean(e.target.closest('.bottom-dock'));}; /* a shortcut typed while a dock tab has focus is not "from the dock" */
  window.addEventListener('pointerdown',f,true);window.addEventListener('keydown',f,true);return()=>{window.removeEventListener('pointerdown',f,true);window.removeEventListener('keydown',f,true);};},[]);
 const dockModeNow=()=>(document.querySelector('main.builder .bottom-dock')?.getAttribute('data-dock-mode')??null) as DockMode|null;
 /** an instrument or a dock tab opened from outside the dock comes to the front: the tool panels go (the learning panels sit above it; from inside the dock nothing goes) */
 function bringDockFront(){frontFor('dock',{dockOpen,dockMode:dockModeNow(),dockTab,simMode,fromDock:inDock.current}).close.forEach(k=>panelClose.current.get(k)?.());}
 useEffect(()=>{const h=hist.current;if(board===h.last||gliding.current)return;if(h.skip){h.skip=false;boardSwap.current=false;h.last=board;return;}
  const swap=boardSwap.current;boardSwap.current=false;h.orphan=false;
  const now=Date.now(),top=h.past[h.past.length-1],wasEmpty=!h.past.length,hadFuture=h.future.length>0;
  if(top&&now-top.t<600&&top.label===notice&&!swap)top.t=now;else h.past.push({b:h.last,label:notice,t:now,swap});
  // v32 perf: a second full render only when something history-driven on screen changes (Undo/Redo enablement, the panel)
  if(h.past.length>150)h.past.shift();h.future=[];h.last=board;if(wasEmpty||hadFuture||historyOpen)setHistTick(x=>x+1);},[board]);
 useEffect(()=>{const prev=prevBoard.current;prevBoard.current=board;const pl=prevLogic.current;prevLogic.current=logicVersion;if(prev===board||!levelPolicy(level).explainToasts)return;
  if(pl===logicVersion)return; /* v32: moving gear around never explains anything — skip the board diff */if(Math.abs(prev.devices.length-board.devices.length)>1||prev.place?.stage!==board.place?.stage)return; /* v76: a step of a place is explained by its own guide */
  let card:TeachingCard|null=null;try{const dev=focus?('id' in focus?focus.id:focus.device):undefined;card=explainChange(prev,board,dev)??explainChange(prev,board);}catch{card=null;}
  if(card){const k=card.title.replace(/[\w.-]*\d[\w./-]*/g,'#');const seen=teachSeen.current.get(k)??0;if(seen>=2)return;teachSeen.current.set(k,seen+1);teachN.current++;setTeach({card,n:teachN.current,quiz:teachN.current>3&&shouldQuiz(level,teachN.current)});}},[board]);
 /** Undo/redo of a pure move (drag, tidy, align) glides the gear back instead of jumping; anything else swaps at once. */
 const gliding=useRef(false),glideTw=useRef<Tween|null>(null);
 /** Undo or redo that swaps one lab for another: a camera set on the other lab's map says nothing about this one, so it is fitted. */
 const swapFit=useRef(false);
 /** most of either board is not on the other: another lab. Gear moved, renamed, deleted or added, however much, is a step and leaves the camera. */
 const otherLab=(from:Board,to:Board,swap=false)=>{if(!from.devices.length)return swap&&to.devices.length>0;/* from an empty map nothing can be compared: the step says whether it changed boards (New workspace, a lab) or was an edit (the first device, delete all) */const now=new Map(from.devices.map(d=>[d.id,d])),kept=to.devices.filter(d=>{const f=now.get(d.id);return Boolean(f&&f.name===d.name&&f.kind===d.kind&&Math.abs(f.x-d.x)<1&&Math.abs(f.y-d.y)<1);}).length*2;return kept<to.devices.length&&kept<from.devices.length&&to.devices.some(d=>now.get(d.id)?.kind!==d.kind)/* a small board that only moved has all its gear */;};
 useEffect(()=>{if(!swapFit.current)return;swapFit.current=false;if(show2D&&board.devices.length)fitRef.current(undefined,{instant:true});},[board]); // eslint-disable-line react-hooks/exhaustive-deps
 function swapBoard(target:Board,swap=false){const h=hist.current,from=board;glideTw.current?.cancel();
  const crossed=swap||Boolean(h.orphan);
  swapFit.current=otherLab(from,target,crossed);
  h.orphan=!target.devices.length&&crossed;
  const strip=(b:Board)=>JSON.stringify({...b,devices:b.devices.map(d=>({...d,x:0,y:0}))});
  const moveOnly=view==='network'&&from.devices.length===target.devices.length&&from.devices.every((d,i)=>target.devices[i]?.id===d.id)&&from.devices.some((d,i)=>d.x!==target.devices[i].x||d.y!==target.devices[i].y)&&from.devices.length<=120&&strip(from)===strip(target);
  if(!moveOnly||motionReduced()){h.skip=true;setBoard(target);return;}
  // v32 perf: the undo/redo glide moves the real groups with DOM transforms (one layer) and writes the board once at the end
  const fm=new Map(from.devices.map(d=>[d.id,d])),a=new Map<string,{x:number;y:number}>(),z=new Map<string,{x:number;y:number}>();
  for(const d of target.devices){const f=fm.get(d.id)!;if(f.x!==d.x||f.y!==d.y){a.set(d.id,{x:f.x,y:f.y});z.set(d.id,{x:d.x,y:d.y});}}
  gliding.current=true;glideTw.current=glideDom(a,z,360,()=>{gliding.current=false;h.skip=true;setBoard(target);});
 }
 const undo=()=>{const h=hist.current,top=h.past[h.past.length-1];const e=h.past.pop();if(!e){note('Nothing to undo.');return;}h.future.push({b:board,label:e.label,t:Date.now(),swap:e.swap});swapBoard(e.b,e.swap);setHistTick(x=>x+1);note(`Undid: ${e.label||'last change'} — Ctrl+Y redoes it.`);};
 const redo=()=>{const h=hist.current,e=h.future.pop();if(!e){note('Nothing to redo.');return;}h.past.push({b:board,label:e.label,t:Date.now(),swap:e.swap});swapBoard(e.b,e.swap);setHistTick(x=>x+1);note(`Redid: ${e.label||'change'}`);};
 const jumpHistory=(kind:'past'|'future',i:number)=>{const h=hist.current;let cur=board,last='',swap=false;
  if(kind==='past')while(h.past.length>i){const e=h.past.pop()!;h.future.push({b:cur,label:e.label,t:Date.now(),swap:e.swap});cur=e.b;last=e.label;swap||=Boolean(e.swap);}
  else while(h.future.length>i){const e=h.future.pop()!;h.past.push({b:cur,label:e.label,t:Date.now(),swap:e.swap});cur=e.b;last=e.label;swap||=Boolean(e.swap);}
  if(cur===board)return;const crossed=swap||Boolean(h.orphan);h.skip=true;swapFit.current=otherLab(board,cur,crossed);h.orphan=!cur.devices.length&&crossed;setBoard(cur);setHistTick(x=>x+1);note(kind==='past'?`Went back to before: ${last||'change'}`:`Redid up to: ${last||'change'}`);};
 void histTick;
 function update(next0:Board,message?:string,keepPath=false,replacing=false){
  setMoveUndo(null); // any other edit: "Undo move" would undo that edit instead
  const next=settleHand(syncPowerFeeds(replacing?next0:forgetChanged(board,syncRackArrivals(board,next0)))); // rack location and PSU feeds follow physical placement, not imported IDs
  setBoard(next);
  /* v44: every destructive edit (remove / delete / clear / reset / erase / replace) gets the same Undo button, whichever panel made it */
  if(message&&DESTRUCTIVE.test(message)&&next!==board){setUndoBoard(board);undoAfter.current=next;undoKind.current='delete';}else setUndoBoard(null);
  if(!keepPath){setHighlight([]);setHops([]);setTraceMessage('');}
  if(message)note(message);
 }
 function select(id:string){
  dismissHoverNow(); /* v39 (B-6): a stale hover card never outlives a new selection */
  if(id!==pick){setConfigPort('');setPortSel([]);}
  setPick(id);setChassisOpen(false);const x=at(board,id);setPlacement(x?.rack||'');setUnit(String(x?.unit||1));setStackTarget('');
 }
 function sceneComponent(devId:string,compId:string){const dv=at(board,devId);if(!dv)return;let c:Component|undefined;try{c=deviceComponents(dv).find(x=>x.id===compId);}catch{c=undefined;}select(devId);setAnatomyOpen(true);if(c)note(`${dv.name}: ${c.label} — ${c.what}`);}
 /** Pulling or inserting a PSU / fan tray is a physical job: run it on the swap bench (real stages, timings, warnings)
     and commit the change to the board at the stage where it really takes effect. Fault toggles (failed) stay instant. */
 function swapFor(before:Device,delta:Partial<Device>,message?:string):boolean{
  // hw (Anatomy), legacy psus / pulledFan (360° viewer and older panels) all describe the same physical bays
  if(!(delta.hw||delta.psus||'pulledFan' in delta)||swapJob)return false;
  const after={...before,...delta},commit=()=>{const b=boardRef.current??board;update({...b,devices:b.devices.map(x=>x.id===before.id?{...x,...delta}:x)},message);};
  const pb=psuBaysOf(before),pa=psuBaysOf(after);
  for(const b0 of pb){const b1=pa.find(x=>x.slot===b0.slot);if(!b1||b0.installed===b1.installed)continue;
   const dir=b0.installed?'remove':'insert',plan=swapPlan(before,'psu',b0.slot),extra:string[]=[];
   if(dir==='remove'){const c=psuCapacity(before),rem=c.availableW-(b0.ok?b0.ratingW||0:0);if(b0.ok&&c.ok>1&&c.baseW>0&&rem<c.baseW)extra.push(`Remaining PSU capacity ${Math.round(rem)} W is below the ${Math.round(c.baseW)} W typical load — expect brown-out or PoE shedding.`);if(!plan.hotSwap&&before.power&&plan.allowed&&!plan.warnings.length)extra.push('Not hot-swappable here: power the device down first.');}
   setSwapJob({id:Date.now(),part:'psu',dir,deviceId:before.id,slot:b0.slot,deviceName:before.name,slotLabel:`PSU ${b0.slot}`,plan:dir==='insert'?{...plan,warnings:[]}:plan,extra,commit,psuCmd:psuShow(before)??null});return true;}
  // Line card / network module swap (Anatomy's module picker): eject the old card (its ports go down), slide the new one in.
  {const mb=before.hw?.modules??[],ma=after.hw?.modules??[];const ch=ma.find(m=>{const o=mb.find(x=>x.slot===m.slot);return m.installed&&(!o||o.model!==m.model||!o.installed);});
   if(ch&&ch.model){const old=mb.find(x=>x.slot===ch.slot),plan=swapPlan(before,'module',ch.slot),steps=moduleSwapSteps(boardRef.current??board,before,ch.slot,ch.model),apply=(i:number,msg:string)=>{const st=steps[i];if(!st)return;const b=boardRef.current??board,drop=new Set(st.dropCables);update({...b,cables:b.cables.filter(c=>!drop.has(c.id)),devices:b.devices.map(x=>x.id===before.id?{...x,...st.device}:x)},msg);};
    const outIdx=steps.findIndex(x=>x.stage==='out'),inIdx=steps.findIndex(x=>x.stage==='inserted'),dropped=steps[inIdx]?.dropCables.length??0;
    setSwapJob({id:Date.now(),part:'module',dir:old?.installed===false?'insert':'replace',deviceId:before.id,slot:ch.slot,deviceName:before.name,slotLabel:`${ch.slot} → ${ch.model}`,plan,extra:dropped?[`${dropped} cable${dropped===1?'':'s'} on ports the new card does not have will be unplugged.`]:[],mid:()=>apply(outIdx,`${before.name}: ${ch.slot} ejected and out — its ports are down.`),commit:()=>apply(inIdx,message??`${before.name}: ${ch.slot} is now ${ch.model}.`)});return true;}}
  const fb=fanBaysOf(before),fa=fanBaysOf(after);
  for(const f0 of fb){const f1=fa.find(x=>x.slot===f0.slot);if(!f1||f0.installed===f1.installed)continue;
   const dir=f0.installed?'remove':'insert',plan=swapPlan(before,'fan',f0.slot);
   setSwapJob({id:Date.now(),part:'fan',dir,deviceId:before.id,slot:f0.slot,deviceName:before.name,slotLabel:`fan tray ${f0.slot}`,plan:dir==='insert'?{...plan,warnings:[]}:plan,extra:[],commit});return true;}
  return false;
 }
 function opticSwap(dv:Device,port:string,to:string,skipDrag=false,pn?:string){
  const cur=seatedModule(dv,port),dir=to==='empty'?'remove':'insert',plan=swapPlan(dv,'optic',port),conn=endpointConnectorText(dv,port);
  const commit=()=>{const b=boardRef.current??board,dl=dirtyLeft.current;dirtyLeft.current=false;update({...b,devices:b.devices.map(x=>{if(x.id!==dv.id)return x;const hw=(x.hw??{}) as {dirty?:Record<string,boolean>};const dirty={...(hw.dirty??{})};if(dir==='insert'){if(dl)dirty[port]=true;else delete dirty[port];}const opn={...(x.opticPn??{})};if(pn&&dir==='insert')opn[port]=pn;else delete opn[port];const vc=pn&&dir==='insert'?vendorCheck(panelSpec(x).brand,modulesForKind(to,panelSpec(x).brand).find(m=>m.pn===pn)):undefined;
   return {...x,optics:{...x.optics,[port]:to as never},opticPn:opn,hw:{...x.hw,dirty} as Device['hw'],...(vc?{}:{})};})},`${dv.name} ${realPortName(dv,port)}: ${dir==='remove'?`removed the ${cur} optic`:`seated ${pn?pn:`a ${to} optic`}`}.${(()=>{if(!pn||dir!=='insert')return '';const v=vendorCheck(panelSpec(dv).brand,modulesForKind(to,panelSpec(dv).brand).find(m=>m.pn===pn));return v.level==='ok'?'':` ${v.reason}`;})()}`);};
  if(dir==='insert'&&cur&&cur!=='empty'){note(`Remove the ${cur} optic first.`);return;}
  setSwapJob({id:Date.now(),part:'optic',dir,deviceId:dv.id,slot:port,deviceName:dv.name,slotLabel:`${dir==='remove'?cur:to} optic · ${realPortName(dv,port)}`,plan:dir==='insert'?{...plan,warnings:[]}:plan,extra:cableAt(board,{device:dv.id,port})&&dir==='remove'?['A cable is plugged into this optic: the link goes down.']:[],latch:/QSFP-DD|OSFP/i.test(conn)?'pull-tab':'bail',skipDrag,autoClose:Boolean(pickAfter.current)||skipDrag&&!opticsTray,noCable:dir==='insert'&&!cableAt(board,{device:dv.id,port}),startsDirty:Boolean(((dv.hw??{}) as {dirty?:Record<string,boolean>}).dirty?.[port])||Boolean((board as {netFaults?:{cause:string;target?:{device?:string;port?:string}}[]}).netFaults?.some(f=>/dirty/i.test(f.cause)&&f.target?.device===dv.id))||(Date.now()%10)<6,commit});
 }
 function patch(id:string,delta:Partial<Device>,message?:string){
  const before=at(board,id);if(before&&swapFor(before,delta,message))return;if(before&&delta.power===true&&!before.power){setBooting(bt=>({...bt,[id]:Date.now()}));window.setTimeout(()=>setBooting(bt=>{const n={...bt};delete n[id];return n;}),reduceMotion?400:6000);}
  update({...board,devices:board.devices.map(x=>x.id===id?{...x,...delta}:x)},message);}
 function setStep(next:Step){
  setTool(next);setTools(true);setLiveOpen(false);setChassisOpen(false);dismissHoverNow();
  if(next==='test'){
   const ends=practiceEndpoints(board);
   if(ends){if(!traceFrom)setTraceFrom(ends[0]);if(!traceTo)setTraceTo(ends[1]);}
  }
 }
 function openPort(e:Endpoint){select(e.device);setConfigPort(e.port);setStep('configure');}
 function clearMagSnap(){if(magSnapRef.current){magSnapRef.current=null;setMagSnap(null);}}
 function clearPressedLinks(){diagram.current?.querySelectorAll('.direct-link.is-pressed').forEach(el=>el.classList.remove('is-pressed'));}
 function abortWire(){
  const w=wireRef.current;wireRef.current=null;setWireDrag(null);clearMagSnap();clearPressedLinks();
  if(w?.pulled&&w.origBoard){hist.current.skip=true;setBoard(w.origBoard);}
 }
 function cancelHeldCable(msg='Cable put back in the tray.'){
  const w=wireRef.current;
  if(w?.pulled&&w.origBoard){
   abortWire();
   if(msg)note('Plugged back into its original port.');
   return true;
  }
  if(!pendingCable&&autoCable===undefined&&!cableGhost)return false;
  setDiagramPortDevice('');cableDrag.current=null;setPendingCable(null);setCablePt(null);setCableGhost(null);clearMagSnap();setAutoCable(undefined);setWhy3d('');
  if(msg)note(msg);
  return true;
 }
 function openLink(id:string,opts:{shift?:boolean;openPanel?:boolean;inspectOnly?:boolean}={}){
  if(toolMode==='delete'&&!opts.inspectOnly){removeSelection([],[id]);return;}
  const openPanel=opts.openPanel??true;
  setSelCables(cur=>toggleCableSelection(cur,id,Boolean(opts.shift)));
  setMulti([]);setPick('');setFocus(null);setLiveOpen(false);
  setChosenCable(id);setTraceId(id);setTraceFull(true);
  if(openPanel)setStep('inspect');
 }
 function showChassis(id:string,disassemble=0){withViewTransition(()=>{select(id);setInitialDisassemble(disassemble);setChassisOpen(true);setLiveOpen(false);dismissHoverNow();},{kind:'chassis',dir:'forward'});}
 function startWiring(id='',port=''){
  // Quick link from a device: start from its first free data port (not a management/console jack) so the map
  // immediately highlights the compatible far-end ports — links always terminate on two real ports.
  const dv=id?at(board,id):undefined;
  if(dv&&!port){const used=new Set(board.cables.flatMap(c=>[c.a,c.b]).filter(e=>e.device===id).map(e=>e.port));port=ports(dv).find(p=>!used.has(p)&&!/mgmt|console|oob|idrac|ipmi|bmc/i.test(endpointConnectorText(dv,p)))??'';
   if(port)note(`Quick link from ${dv.name} ${realPortName(dv,port)}: click a highlighted port on the far device.`);}
  setStep('cables');setWireStart({device:id,port});setWireEnd(noEnd());}
 function openCLI(id:string){select(id);if(cliBottom&&cliKindOf(at(board,id))!=='none'){setFocus(f=>f?{kind:'device',id}:f);setLiveOpen(false);bringDockFront();showCli(id);return;}setFocus({kind:'device',id});setLiveOpen(true);dismissHoverNow();revealInspector();}
 const portActionRef=useRef<(a:PortAction)=>void>(()=>{});
 useEffect(()=>{const f=(e:Event)=>portActionRef.current((e as CustomEvent<PortAction>).detail);window.addEventListener('atlas:port-action',f);return()=>window.removeEventListener('atlas:port-action',f);},[]);
 /** v40 port card quick actions (shut / no shut / set access VLAN / locate LED / CLI on the interface; cable test runs in the card). */
 function portAction(a:PortAction){const dv=at(board,a.device);if(!dv)return;const nm=`${dv.name} ${portDisplayName(dv,a.port)}`;
  if(a.kind==='shut'||a.kind==='noshut'){const dis=a.kind==='shut';update({...board,devices:board.devices.map(x=>x.id!==dv.id?x:{...x,disabled:dis?[...new Set([...x.disabled,a.port])]:x.disabled.filter(q=>q!==a.port)})},`${nm} ${portAdminPhrase(dv,a.port,!dis)}`);}
  else if(a.kind==='vlan'&&a.vlan){update({...board,devices:board.devices.map(x=>x.id!==dv.id?x:{...x,portProfiles:{...(x.portProfiles??{}),[a.port]:{mode:'access',vlan:a.vlan!}}})},`${nm}: access VLAN ${a.vlan}${(p=>p?` (${p})`:'')(actionPhrase(dv,'access-port',{port:a.port,vlan:a.vlan}))}`);}
  else if(a.kind==='locate'){const hw=((dv as {hw?:Record<string,unknown>}).hw??{}) as Record<string,unknown>,on=hw.locatePort!==a.port;update({...board,devices:board.devices.map(x=>x.id!==dv.id?x:{...x,hw:{...hw,locatePort:on?a.port:undefined}} as Device)},on?`${nm}: locator LED blinking (blue) — find it on the faceplate`:`${nm}: locator LED off`);}
  else if(a.kind==='cli'){openCLI(dv.id);setConfigPort(a.port);}
 }
 portActionRef.current=portAction; /* deep-dive cards (map card) dispatch atlas:port-action */

 const removeById=useCallback((id:string)=>{
  const res=deleteDevice(board,id);
  if(!res.removed)return;
  setUndoBoard(board);undoAfter.current=res.board;undoKind.current='delete';
  setBoard(res.board);
  setHighlight([]);setHops([]);setTraceMessage('');
  note(`${res.message} Undo (Ctrl+Z) restores it.`);
  setHover(h=>h?.id===id?null:h);
  setWireStart(s=>s.device===id?noEnd():s);setWireEnd(s=>s.device===id?noEnd():s);
  setTraceFrom(s=>s===id?'':s);setTraceTo(s=>s===id?'':s);
  if(pick===id){setPick('');setChassisOpen(false);setLiveOpen(false);}
 },[board,pick]);

 useEffect(()=>{
  const onKey=(e:KeyboardEvent)=>{
   if(e.defaultPrevented||plansRef.current)return;
   if(e.key==='Escape'){
    if(diagramPortDevice){setDiagramPortDevice('');e.preventDefault();return;}
    if(wireRef.current?.pulled||pendingCable||autoCable!==undefined){cancelHeldCable();return;}
    if(checkOpenRef.current&&!(e.target instanceof Element&&e.target.closest('input,textarea,select'))){setCheckOpen(false);return;} // v44 QA P2: Esc closes Check my setup
    {const typingHere=e.target instanceof Element&&Boolean(e.target.closest('input,textarea,select'));if(!typingHere&&escPanels.current.howto){setHowtoOpen(false);return;}if(!typingHere&&escPanels.current.learn){setLearnHost(null);return;}} // v46: Esc closes the open learning panel, like every other panel
    {const top=panelStack.current[panelStack.current.length-1];const tg=e.target instanceof Element?e.target:null;if(top&&top!=='howto'&&top!=='learn'/* their own Esc rule above (a running Academy ticket is never thrown away) */&&!(tg?.closest('input,textarea,select')&&!tg.closest('.path-host,.planner,.traffic-panel,.fail-lab,.osi-lens,.history-panel,.dnd-proc-host'))){panelClose.current.get(top)?.();panelStack.current=panelStack.current.slice(0,-1);return;}}
    if(marquee||multi.length>1||selCables.length){setMarquee(null);setMulti([]);setSelCables([]);return;} // a group selection clears first (2D and 3D)
    if(focus){setFocus(null);setLiveOpen(false);return;}
    if(chassisOpen){withViewTransition(()=>setChassisOpen(false),{kind:'chassis',dir:'back'});return;}
    if(multi.length){setMulti([]);return;}
    if(hover){dismissHoverNow();return;}
    if(connecting&&(wireStart.device||wireEnd.device)){setWireStart(noEnd());setWireEnd(noEnd());return;}
    // Escape inside the tools panel closes it and returns focus to its toggle (keyboard users are not stranded)
    if(tools&&document.activeElement instanceof Element&&document.activeElement.closest('#builder-workflow')){e.preventDefault();refocusToggle.current=true;setTools(false);return;}
    if(pick&&!(e.target instanceof Element&&e.target.closest('input,textarea,select,.bottom-dock,.terminal,.xterm'))){setPick('');return;} // v51: Esc clears the selection last, so the next Esc can reach the dock
   }
   const tag=(document.activeElement?.tagName||'').toUpperCase();
   const inForm=tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA'||(e.target instanceof Element&&Boolean(e.target.closest('[contenteditable],.terminal,.xterm')));
   const onUiBtn=e.target instanceof Element&&Boolean(e.target.closest('button,[role="button"]'))&&!e.target.closest('svg.builder-diagram [data-cable],svg.builder-diagram [data-device],svg.diagram-svg [data-dev],svg.diagram-svg [data-cable-id],svg.diagram-svg [data-pill]');
   if(inForm||onUiBtn)return;
   if((e.key==='Delete'||e.key==='Backspace')&&selActsRef.current.del()){e.preventDefault();return;} /* v42: selected cables & devices delete cleanly as one undoable change */
   if((e.key==='Delete'||e.key==='Backspace')&&pick){e.preventDefault();removeById(pick);}
  };
  window.addEventListener('keydown',onKey);
  return()=>window.removeEventListener('keydown',onKey);
 },[diagramPortDevice,pick,hover,focus,pendingCable,autoCable,multi.length,marquee,connecting,wireStart.device,wireEnd.device,chassisOpen,liveOpen,removeById,dismissHoverNow,tools]);

 useEffect(()=>{
  const onKey=(e:KeyboardEvent)=>{
   if(document.querySelector('.start-screen'))return;
   if(plansRef.current&&!((e.ctrlKey||e.metaKey)&&/^[koseyz]$/i.test(e.key)))return;
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setPaletteOpen(o=>!o);return;}
   {const tg=e.target as Element|null,typing=tg?.closest?.('input,textarea,select,[contenteditable],.terminal,.xterm');
    if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&!typing){const k=e.key.toLowerCase();
     if(k==='a'){e.preventDefault();selActsRef.current.all();return;}if(k==='c'&&!window.getSelection()?.toString()){if(selActsRef.current.copy())e.preventDefault();return;}if(k==='v'){e.preventDefault();selActsRef.current.paste();return;}if(k==='d'){e.preventDefault();selActsRef.current.dup();return;}}}
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='o'){e.preventDefault();keysRef.current.open();return;}
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();keysRef.current.save();return;}
   if(!e.defaultPrevented&&!isTypingTarget(e.target)&&!isTypingTarget(document.activeElement)&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='e'){e.preventDefault();keysRef.current.exportPack();return;}
   if((e.ctrlKey||e.metaKey)&&!(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement)&&(e.key.toLowerCase()==='z'||e.key.toLowerCase()==='y')){e.preventDefault();if(e.key.toLowerCase()==='y'||e.shiftKey)keysRef.current.redo();else keysRef.current.undo();return;}
   const tag=(document.activeElement?.tagName||'').toUpperCase();
   /* v49 owner ask: single-letter tool and panel shortcuts need Alt / Option (Alt+V, Alt+H…), so typing — in the CLI, a console,
      a search box or anywhere else — never switches a tool or opens a panel; and nothing fires while focus is in a text field */
   if(tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA'||e.ctrlKey||e.metaKey||isTypingTarget(e.target)||isTypingTarget(document.activeElement))return;
   if(!e.altKey&&e.key!=='?')return;
   const letter=e.code.startsWith('Key')?e.code.slice(3).toLowerCase():e.code.startsWith('Digit')?e.code.slice(5):e.key; /* the physical key: Option+V on a Mac types "√" */
   // a focused 3D view owns its camera keys (WASD/arrows orbit, Q/E dolly, F frame, 0–6 presets): don't also switch map tools
   if(document.activeElement&&rigs().some(r=>r.dom===document.activeElement)&&/^([wasdqef0-6]|Arrow.*)$/i.test(e.key))return;
   if(e.key==='?'&&!e.altKey){e.preventDefault();setHelpOpen(o=>!o);return;}
   if(!e.altKey)return;
   if(letter==='f'){e.preventDefault();keysRef.current.zoom();}
   else if(letter==='0'){e.preventDefault();keysRef.current.fit();}
   else if(letter==='g'){e.preventDefault();keysRef.current.guide();}
   else if(letter==='t'){e.preventDefault();keysRef.current.traffic();}
   else if(letter==='l'){e.preventDefault();keysRef.current.planner();}
   else if(letter==='k'){e.preventDefault();keysRef.current.health();}
   else if(letter==='c'&&!e.shiftKey&&keysRef.current.check){e.preventDefault();keysRef.current.check();} /* Alt+C = Check my setup */
   else if(letter==='o'){e.preventDefault();keysRef.current.osi();}
   else if(letter==='r'&&!e.shiftKey&&keysRef.current.rotate?.()){e.preventDefault();} /* Alt+R turns the selected device 45° (undoable) */
   else{const m:Record<string,ToolMode>={v:'select',h:'pan',i:'inspect',d:'delete',n:'note',p:'pdu'};const k=m[letter];if(k&&!e.shiftKey){e.preventDefault();keysRef.current.mode(k);}}
  };
  window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);
 },[]);
 function undoDelete(){
  if(!undoBoard)return;
  const swap=undoKind.current==='replace'&&otherLab(board,undoBoard,true);
  if(swap){boardSwap.current=true;swapFit.current=true;}
  setBoard(undoBoard);
  setUndoBoard(null);
  note(swap?'Restored previous workspace.':'Restored deleted equipment and cables.');
 }

 function point(e:ReactPointerEvent<SVGElement>){const svg=diagram.current!,p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const m=svg.getScreenCTM();return m?p.matrixTransform(m.inverse()):p;}
 function shift(id:string,x:number,y:number){
  const nx=Math.round(Math.max(MIN_X,Math.min(MAX_X,x))),ny=Math.round(Math.max(MIN_Y,Math.min(MAX_Y,y)));
  setBoard(old=>{
   const dev=at(old,id);if(!dev)return old;
   const members=new Set(stackChain(old,dev.id).map(m=>m.id));
   return {...old,devices:old.devices.map(item=>members.has(item.id)?{...item,x:nx,y:ny}:item)};
  });
 }

 const ease=(t:number)=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
 /** Glide gear to new spots (or jump when reduced motion is on); one Undo restores the old layout. */
 function animateLayout(target:Map<string,[number,number]>,message:string,quiet=false){
  if(!target.size){if(!quiet)note('Nothing to arrange yet.');return;}
  // nothing would move: say so (or stay silent after a lab load) instead of claiming a tidy
  if([...target].every(([id,t])=>{const d=at(board,id);return !d||Math.round(d.x)===Math.round(t[0])&&Math.round(d.y)===Math.round(t[1]);})){if(!quiet)note('Already tidy — nothing moved.');return;}
  setLayoutUndo(board);
  const start=new Map(board.devices.map(v=>[v.id,[v.x,v.y] as [number,number]]));
  const apply=(t:number)=>{if(quiet)hist.current.skip=true;/* part of loading the lab, not a step of its own: one Undo goes back to the board before */setBoard(old=>({...old,devices:old.devices.map(v=>{const to=target.get(v.id),from=start.get(v.id);if(!to||!from)return v;return {...v,x:Math.round(from[0]+(to[0]-from[0])*t),y:Math.round(from[1]+(to[1]-from[1])*t)};})}));};
  window.cancelAnimationFrame(tween.current);layoutTw.current?.cancel();
  // Shared motion library glide, transform-only (v32): the groups slide on their own layer, the board is written once at the end.
  const a=new Map<string,{x:number;y:number}>(),z=new Map<string,{x:number;y:number}>();
  for(const [id,to] of target){const f=start.get(id);if(f&&(f[0]!==to[0]||f[1]!==to[1])){a.set(id,{x:f[0],y:f[1]});z.set(id,{x:Math.round(to[0]),y:Math.round(to[1])});}}
  // a quiet (lab-load) tidy only announces itself when it really rearranged the board (mean move > 60 map units)
  if(quiet)rebaseExport.current=true; /* the lab's own auto-tidy is part of loading it, not an unexported change */
  if(quiet){let tot=0;for(const [id,f] of a){const t=z.get(id)!;tot+=Math.hypot(t.x-f.x,t.y-f.y);}if(!a.size||tot/Math.max(1,target.size)<=60)message='';}
  const say=(m:string)=>{if(m)note(m);};
  if(motionReduced()||view!=='network'){apply(1);say(message);return;}
  const tw=glideDom(a,z,420,()=>{apply(1);if(layoutTw.current===tw){say(message);layoutTw.current=null;}});layoutTw.current=tw;
 }
 const layoutTw=useRef<Tween|null>(null),camTw=useRef<Tween|null>(null);
 const camTween=useRef(0);
 /* v36 camera: during any gesture (wheel, pinch, pan, buttons, Fit, zoom-to-device) the camera lives in a ref and is painted as
    one compositor transform over the last committed render; React state (cam2d) is committed once, when the gesture settles. */
 const camRef=useRef(cam2d);camRef.current=cam2d;
 function camLiveOn(){return Boolean(camLive.current);}
 /** worker results that land during a gesture wait for its settle (one commit), then apply together */
 const afterSettle=useRef<(()=>void)[]>([]);
 function whenSettled(f:()=>void){if(camLive.current)afterSettle.current.push(f);else f();}
 function flushSettled(){setGestureActive(false);const q=afterSettle.current;afterSettle.current=[];for(const f of q)f();}
 const camLive=useRef<{cam:Cam;pending?:Cam;raf:number;settleT:number;glide:boolean;org?:{l:number;t:number};lastPaint?:number;fd?:number}|null>(null);
 const camBox=():Box=>({W:diagram.current?.clientWidth||mapSize.w,H:diagram.current?.clientHeight||mapSize.h,baseW:BASE_W,baseH:BASE_H});
 const camNow=():Cam=>camLive.current?.cam??camRef.current;
 function paintLiveNow(){const L=camLive.current,sv=diagram.current;if(!L||!sv)return;const t=liveTransform(camRef.current,L.cam,camBox());
  const tf=`translate(${t.tx.toFixed(2)}px,${t.ty.toFixed(2)}px) scale(${t.s.toFixed(5)})`;
  for(const el of [sv,sv.parentElement?.querySelector<SVGSVGElement>(':scope > .carry-layer')]){if(!el)continue;el.style.transformOrigin='0 0';el.style.transform=tf;}
  if(!(window as unknown as {__dbgNoLive?:boolean}).__dbgNoLive&&!sv.classList.contains('cam-live'))sv.classList.add('cam-live'); /* no hover / hit-testing while the layer moves */}
 /** how long this machine takes from an input to the next painted frame (persists across gestures) */

 function paintLive(){const L=camLive.current;if(!L||L.raf)return;L.raf=requestAnimationFrame(()=>{const C=camLive.current;if(C)C.raf=0;paintLiveNow();});}
 function clearLive(){setGestureActive(false);diagram.current?.closest('.map-stage')?.classList.remove('cam-moving');try{diagram.current?.unpauseAnimations();}catch{/* no SMIL */}const L=camLive.current;if(L?.raf)cancelAnimationFrame(L.raf);if(L?.settleT)window.clearTimeout(L.settleT);camLive.current=null;const sv=diagram.current;if(!sv)return;
  for(const el of [sv,sv.parentElement?.querySelector<SVGSVGElement>(':scope > .carry-layer')]){if(!el)continue;el.style.transform='';el.style.transformOrigin='';}sv.classList.remove('cam-live');}
 function setLive(c:Cam,glide=false){if(!glide)markInput();if(!camLive.current){setGestureActive(true);/* a gesture starts: hover cards hide by CSS now (no commit) and their state clears in the settle commit */
   diagram.current?.closest('.map-stage')?.classList.add('cam-moving');try{diagram.current?.pauseAnimations();}catch{/* no SMIL */} /* traffic dots (SMIL) freeze while the layer moves: no re-raster per frame */afterSettle.current.push(()=>{setHoverRaw(null);setHoverPortRaw(null);setHoverDevRaw('');setRouteHoverRaw('');});}const L=camLive.current??(camLive.current={cam:c,raf:0,settleT:0,glide});L.cam=c;L.glide=glide;paintLive();}
 /** commit the live camera once (a transition: typing in the CLI / Config pre-empts the re-render) */
 function settleLive(){const L=camLive.current;if(!L)return;if(L.settleT){window.clearTimeout(L.settleT);L.settleT=0;}
  if(panDrag.current?.moved||L.glide){scheduleSettle();return;} // still panning / gliding
  if(sameCam(L.cam,camRef.current)){clearLive();flushSettled();return;}
  const c={x:Number(L.cam.x.toFixed(2)),y:Number(L.cam.y.toFixed(2)),zoom:Number(L.cam.zoom.toFixed(4))};L.cam=c;L.pending=c;paintLiveNow();/* v36.2: a plain (not transition) commit: a transition can be pre-empted by typing and land later, after the next gesture began */setCam2d(c);flushSettled();}
 /** v36.2: the gesture has ended only when no input came for 220 ms AND at least two animation frames ran since the last
     input. Browsers deliver wheel / pointer input aligned to frames, so on a slow machine (500 ms frames) the next notch is
     still queued when a 220 ms timer fires — a frame with no input is the proof the stream really paused. No time caps. */
 const lastInput=useRef(0),inputSeq=useRef(0);
 function markInput(){lastInput.current=performance.now();inputSeq.current++;}
 function scheduleSettle(ms0=220){const L=camLive.current;if(!L)return;if(L.settleT)window.clearTimeout(L.settleT);
  const left=Math.max(16,ms0-(performance.now()-lastInput.current));
  L.settleT=window.setTimeout(()=>{const C=camLive.current;if(!C)return;C.settleT=0;
   if(performance.now()-lastInput.current<ms0-1){scheduleSettle(ms0);return;}
   const nav=navigator as Navigator&{scheduling?:{isInputPending?:(o?:{includeContinuous?:boolean})=>boolean}};
   if(nav.scheduling?.isInputPending?.({includeContinuous:true})){scheduleSettle(ms0);return;}
   const seq=inputSeq.current;requestAnimationFrame(()=>requestAnimationFrame(()=>{const D=camLive.current;if(!D||D.settleT)return;
    if(inputSeq.current!==seq||pinch.current||panDrag.current?.moved){scheduleSettle(ms0);return;}settleLive();}));},left);}
 // after a commit: the DOM now matches cam2d — drop the transform, or re-base it if the gesture went on meanwhile
 useLayoutEffect(()=>{const L=camLive.current;if(!L)return;if(L.pending&&sameCam(L.pending,cam2d)){L.pending=undefined;if(sameCam(L.cam,cam2d)&&!L.glide&&!panDrag.current?.moved){clearLive();return;}}
  paintLiveNow();},[cam2d]); // eslint-disable-line react-hooks/exhaustive-deps
 function glideCamera(to:{x:number;y:number;zoom:number},duration=320){
  window.cancelAnimationFrame(camTween.current);camTw.current?.cancel();
  if(reduceMotion||!diagram.current){clearLive();setCam2d(to);return;}
  const from=camNow();glideTo.current=to;setLive(from,true);
  const tw=animate(k=>setLive({x:from.x+(to.x-from.x)*k,y:from.y+(to.y-from.y)*k,zoom:from.zoom+(to.zoom-from.zoom)*k},k<1),{ease:motionEase.outCubic,duration});
  camTw.current=tw;tw.done.then(()=>{if(camTw.current!==tw)return;const L=camLive.current;if(L){L.glide=false;L.cam=to;markInput();scheduleSettle(220);}}); // repeated zoom clicks / keys stay one gesture
 }
 /* v46: a press during a camera glide (lab-load fit, Fit, zoom to device) stops the glide at the current pose and lands on
    what is under the pointer — the map never swallows an early click. The glide's layer is committed synchronously, then the
    press (and its click) is re-targeted to the element now under the pointer. */
 const glideTo=useRef<Cam|null>(null);
 function interruptGlide():boolean{const L=camLive.current;if(!L||!(L.glide||camTw.current)||panDrag.current?.moved||pinch.current)return false;
  camTw.current?.cancel();camTw.current=null;window.cancelAnimationFrame(camTween.current);
  const c={x:Number(L.cam.x.toFixed(2)),y:Number(L.cam.y.toFixed(2)),zoom:Number(L.cam.zoom.toFixed(4))};
  if(glideTo.current&&glideTo.current===lastFit.current)lastFit.current=c; /* a press cut the fit short: the learner did not choose this camera, so the next size change finishes the fit */
  clearLive();flushSync(()=>setCam2d(c));flushSettled();return true;}
 const interruptRef=useRef(interruptGlide);interruptRef.current=interruptGlide;
 useEffect(()=>{let retarget:{el:Element;until:number}|null=null;
  const down=(e:PointerEvent)=>{const sv=diagram.current,t=e.target as Element|null;const stg=sv?.closest('.map-stage');if(!sv||!t)return;
   /* any press stops a glide (a card or panel over the map included) — only a press on the map itself is re-targeted */
   if(!(t===sv||sv.contains(t)||t===sv.parentElement||(stg&&(t===stg||(stg.contains(t)&&!t.closest('button,input,select,textarea,[role=dialog],.bottom-dock,.live-guide,.sel-bar')))))){interruptRef.current();return;} /* the moving layer can slide out from under the pointer: a press on the stage itself counts too */
   if(!interruptRef.current())return;
   const el=document.elementFromPoint(e.clientX,e.clientY);if(!el||el===t||!sv.contains(el))return;
   e.stopImmediatePropagation();e.preventDefault();retarget={el,until:performance.now()+1500};
   el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,composed:true,clientX:e.clientX,clientY:e.clientY,screenX:e.screenX,screenY:e.screenY,button:e.button,buttons:e.buttons,pointerId:e.pointerId,pointerType:e.pointerType,isPrimary:e.isPrimary,shiftKey:e.shiftKey,altKey:e.altKey,ctrlKey:e.ctrlKey,metaKey:e.metaKey}));};
  const click=(e:MouseEvent)=>{const r=retarget;if(!r)return;retarget=null;if(performance.now()>r.until||e.target===r.el||(e.target instanceof Node&&r.el.contains(e.target)))return;
   e.stopImmediatePropagation();e.preventDefault();r.el.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,composed:true,clientX:e.clientX,clientY:e.clientY,button:e.button,detail:e.detail,shiftKey:e.shiftKey,altKey:e.altKey,ctrlKey:e.ctrlKey,metaKey:e.metaKey}));};
  window.addEventListener('pointerdown',down,true);window.addEventListener('click',click,true);
  return()=>{window.removeEventListener('pointerdown',down,true);window.removeEventListener('click',click,true);};},[]);
 /** Tidy: layered by role (edge → core/distribution → access → servers → endpoints), ordered to reduce crossings. */
 function tidyLayout(auto=false){
  if(!auto&&diagramShownRef.current){const next={...board};delete next.diagramLayout;if(board.diagramLayout)update(next,'Diagram auto-arranged. The 2D map layout is unchanged.');else note('The diagram is already auto-arranged.');return;}
  // after a lab load: a lab that arrives with a designed layout (no chassis overlapping another) is left exactly as designed
  if(auto){const bx=board.devices.filter(v=>!v.stackOn).map(v=>{const ps=panelSpec(v);return [v.x-ps.w/2,v.y-ps.h/2,v.x+ps.w/2,v.y+ps.h/2];});
   if(!bx.some((a,i)=>bx.some((c,j)=>j>i&&a[0]<c[2]&&a[2]>c[0]&&a[1]<c[3]&&a[3]>c[1])))return;}
  const roots=board.devices.filter(v=>!v.stackOn);
  const neigh=(id:string)=>board.cables.flatMap(c=>c.a.device===id?[c.b.device]:c.b.device===id?[c.a.device]:[]).map(n=>stackRoot(board,at(board,n)!).id);
  const endpoint=(k:string)=>k==='workstation'||k==='ap'||k==='phone';
  // Campus: access = switches with end users. Data center (no end users): leaf = switches with servers.
  const anyEdgeSwitch=roots.some(v=>v.kind==='switch'&&neigh(v.id).some(n=>endpoint(at(board,n)!.kind)));
  const tierOf=(v:Device)=>v.kind==='router'||v.kind==='firewall'?0:v.kind==='switch'?(neigh(v.id).some(n=>{const k=at(board,n)!.kind;return endpoint(k)||(!anyEdgeSwitch&&k==='server');})?2:1):v.kind==='server'||v.kind==='patch'?3:v.kind==='power'?5:4; /* rack power gets its own bottom row, out of the topology */
  const tiers=[0,1,2,3,4,5].map(t=>roots.filter(v=>tierOf(v)===t).sort((a,b)=>a.x-b.x)).filter(t=>t.length);
  const target=new Map<string,[number,number]>();let y=150;
  // Wrap very wide tiers into several rows so large designs stay readable.
  const wrapped:Device[][]=[];for(const row of tiers){let cur:Device[]=[],w=0;for(const v of row){const vw2=panelSpec(v).w+80;if(cur.length&&w+vw2>2400){wrapped.push(cur);cur=[];w=0;}cur.push(v);w+=vw2;}if(cur.length)wrapped.push(cur);}
  for(const row of wrapped){
   const placed=row.map(v=>{const xs=neigh(v.id).map(n=>target.get(n)?.[0]).filter((n):n is number=>n!==undefined);return {v,key:xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:v.x};}).sort((a,b)=>a.key-b.key);
   const widths=placed.map(p=>panelSpec(p.v).w),gap=80,total=widths.reduce((a,b)=>a+b,0)+gap*(placed.length-1);
   const rowH=Math.max(...placed.map(p=>panelSpec(p.v).h));
   let x=620-total/2;
   placed.forEach((p,i)=>{target.set(p.v.id,[Math.round(x+widths[i]/2),Math.round(y+rowH/2)]);x+=widths[i]+gap;});
   y+=rowH+120;
  }
  animateLayout(target,auto?`${notice.replace(/\s*Tidied by role.*$/,'')} Tidied by role — Undo layout to go back.`:'Tidied by role: edge, core/distribution, access, servers, then endpoints. Use Undo layout to go back.',auto);
  window.setTimeout(()=>fitRef.current(),reduceMotion?0:460);
 }
 /** v42 box select (Visio / AutoCAD rule): dragged left→right = "window", only what lies fully inside; right→left =
     "crossing", everything the box touches. Devices by their drawn panel, cables by their two plugged ends (window) or a
     touch of the line between them (crossing). Stacked members follow their stack root. */
 function boxSelect(ax:number,ay:number,bx:number,by:number):{devices:string[];cables:string[];fully:boolean}{
  const fully=bx>=ax,x0=Math.min(ax,bx),x1=Math.max(ax,bx),y0=Math.min(ay,by),y1=Math.max(ay,by);
  const inBox=(x:number,y:number)=>x>=x0&&x<=x1&&y>=y0&&y<=y1;
  // the device's drawn extent in map units (its rendered element, so rotated / 0U gear counts as drawn), else its panel
  const svgEl=diagram.current,inv=svgEl?.getScreenCTM()?.inverse();
  const extent=(v:Device):[number,number,number,number]|undefined=>{const el=svgEl?.querySelector(`[data-device="${v.id}"]`);if(el&&inv){const r=el.getBoundingClientRect();if(r.width>0){const P=(x:number,y:number)=>{const q=svgEl!.createSVGPoint();q.x=x;q.y=y;const m=q.matrixTransform(inv);return [m.x,m.y];};const [ax0,ay0]=P(r.left,r.top),[ax1,ay1]=P(r.right,r.bottom);return [ax0,ay0,ax1,ay1];}}
   let c:[number,number];try{c=nodeCoords(v);}catch{return undefined;}const ps=panelSpec(v);return [c[0]-ps.w/2,c[1]-ps.h/2,c[0]+ps.w/2,c[1]+ps.h/2];};
  const devs=board.devices.filter(v=>{if(view==='network'&&v.stackOn)return false;const e=extent(v);if(!e)return false;
   return fully?inBox(e[0],e[1])&&inBox(e[2],e[3]):!(e[2]<x0||e[0]>x1||e[3]<y0||e[1]>y1);}).map(v=>v.id);
  const seg=(px:number,py:number,qx:number,qy:number)=>{if(inBox(px,py)||inBox(qx,qy))return true;for(let k=1;k<12;k++){const t=k/12;if(inBox(px+(qx-px)*t,py+(qy-py)*t))return true;}return false;};
  const cabs=board.cables.filter(c=>{const da=at(board,c.a.device),db=at(board,c.b.device);if(!da||!db)return false;let pa:[number,number],pb:[number,number];try{pa=portCoords(da,c.a.port);pb=portCoords(db,c.b.port);}catch{return false;}
   return fully?inBox(...pa)&&inBox(...pb):seg(pa[0],pa[1],pb[0],pb[1]);}).map(c=>c.id);
  return {devices:devs,cables:cabs,fully};
 }
 /** Delete everything selected (devices with their cables, plus selected data & service cables) as one undoable change. */
 function removeSelection(ids:string[],cables:string[]=[]){
  let b=board;const names:string[]=[];for(const id of ids){const r=deleteDevice(b,id);if(r.removed){b=r.board;names.push(at(board,id)?.name??id);}}
  const cs=cables.filter(c=>b.cables.some(x=>x.id===c));if(cs.length)b={...b,cables:b.cables.filter(x=>!cs.includes(x.id))};
  const scIds=cables.filter(c=>serviceCables(b).some(x=>x.id===c));
  for(const sid of scIds){const r=applyCableAction(b,sid,{kind:'unplug'});if(r.board)b=r.board;}
  const cabCount=cs.length+scIds.length;
  if(b===board)return;setUndoBoard(board);undoAfter.current=b;undoKind.current='delete';setBoard(b);
  setMulti([]);setSelCables([]);setPinCable(null);setReplug(null);setHighlight([]);setHops([]);setTraceMessage('');setHover(null);setFocus(null);setLiveOpen(false);if(ids.includes(pick))setPick('');
  note(`Deleted ${names.length?`${names.length} device${names.length===1?'':'s'}`:''}${names.length&&cabCount?' and ':''}${cabCount?`${cabCount} cable${cabCount===1?'':'s'}`:''}. Undo (Ctrl+Z) restores ${names.length+cabCount===1?'it':'them'}.`);
 }
 /** Copy / paste / duplicate a selection: devices keep their configuration; cables between copied devices come along. */
 const clip=useRef<{devices:Device[];cables:Board['cables']}|null>(null);
 function copySelection(ids:string[]){const set=new Set(ids);const devices=board.devices.filter(d=>set.has(d.id));if(!devices.length)return false;clip.current={devices:JSON.parse(JSON.stringify(devices)),cables:JSON.parse(JSON.stringify(board.cables.filter(c=>set.has(c.a.device)&&set.has(c.b.device))))};note(`Copied ${devices.length} device${devices.length===1?'':'s'}${clip.current.cables.length?` and ${clip.current.cables.length} cable${clip.current.cables.length===1?'':'s'}`:''} — Ctrl+V pastes.`);return true;}
 function pasteClip(){const c=clip.current;if(!c?.devices.length)return note('Nothing copied yet — select devices and press Ctrl+C (or Copy).');if(board.devices.length+c.devices.length>MAX_DEVICES)return note(`The lab supports up to ${MAX_DEVICES} devices.`);
  const map=new Map(c.devices.map(d=>[d.id,key()]));const taken=new Set(board.devices.map(d=>d.name));const nm=(n:string)=>{let k=`${n} copy`,i=2;while(taken.has(k))k=`${n} copy ${i++}`;taken.add(k);return k;};
  const devs=c.devices.map(d=>({...d,id:map.get(d.id)!,name:nm(d.name),x:d.x+48,y:d.y+48,rack:'',unit:1,stackOn:d.stackOn&&map.has(d.stackOn)?map.get(d.stackOn):undefined}) as Device);
  const cabs=c.cables.map(x=>({...x,id:key(),a:{...x.a,device:map.get(x.a.device)!},b:{...x.b,device:map.get(x.b.device)!}}));
  update({...board,devices:[...board.devices,...devs],cables:[...board.cables,...cabs]},`Pasted ${devs.length} device${devs.length===1?'':'s'}${cabs.length?` with ${cabs.length} cable${cabs.length===1?'':'s'}`:''}.`);
  setMulti(devs.map(d=>d.id));setSelCables([]);clip.current={devices:c.devices.map(d=>({...d,x:d.x+48,y:d.y+48})),cables:c.cables};}
 function duplicateSelection(ids:string[]){const keep=clip.current;if(copySelection(ids)){pasteClip();}clip.current=keep??clip.current;}
 selActsRef.current={del:()=>{if(multi.length||selCables.length){removeSelection(multi,selCables);return true;}return false;},all:()=>{const ids=board.devices.filter(v=>view==='dc'?Boolean(v.rack||v.zeroU):!v.stackOn).map(v=>v.id);setMulti(ids);setSelCables(board.cables.map(c=>c.id));note(`Selected all ${ids.length} devices and ${board.cables.length} cables.`);},
  copy:()=>copySelection(multi.length?multi:pick?[pick]:[]),paste:pasteClip,dup:()=>{const ids=multi.length?multi:pick?[pick]:[];if(ids.length)duplicateSelection(ids);}};
 function alignSelection(mode:'top'|'middle'|'left'|'distribute'){
  const sel=multi.map(id=>at(board,id)).filter((v):v is Device=>Boolean(v)&&!v!.stackOn);
  if(sel.length<2)return;
  const target=new Map<string,[number,number]>();
  if(mode==='top'){const top=Math.min(...sel.map(v=>v.y-panelSpec(v).h/2));sel.forEach(v=>target.set(v.id,[v.x,Math.round(top+panelSpec(v).h/2)]));}
  if(mode==='middle'){const yc=Math.round(sel.reduce((a,v)=>a+v.y,0)/sel.length);sel.forEach(v=>target.set(v.id,[v.x,yc]));}
  if(mode==='left'){const left=Math.min(...sel.map(v=>v.x-panelSpec(v).w/2));sel.forEach(v=>target.set(v.id,[Math.round(left+panelSpec(v).w/2),v.y]));}
  if(mode==='distribute'){const s2=[...sel].sort((a,b)=>a.x-b.x),total=s2.reduce((a,v)=>a+panelSpec(v).w,0);let x=s2[0].x-panelSpec(s2[0]).w/2;const span=Math.max(total+60*(s2.length-1),s2.at(-1)!.x+panelSpec(s2.at(-1)!).w/2-x),gap=(span-total)/(s2.length-1);s2.forEach(v=>{const w=panelSpec(v).w;target.set(v.id,[Math.round(x+w/2),v.y]);x+=w+gap;});}
  animateLayout(target,`Aligned ${sel.length} devices (${mode}).`);
 }
 /** Snap the dragged device's center to neighbours' centers/edges, else to a 10-unit grid; returns guides to draw. */
 function snapPoint(id:string,cx:number,cy:number){
  const me=at(board,id);if(!me)return {x:cx,y:cy,g:[] as {x?:number;y?:number}[]};
  const ms=panelSpec(me),others=board.devices.filter(v=>v.id!==id&&!multi.includes(v.id)&&!v.stackOn&&!(drag.current?.group.some(gm=>gm.id===v.id)));
  let x=Math.round(cx/10)*10,y=Math.round(cy/10)*10;const g:{x?:number;y?:number}[]=[];
  let bx=9,by=9;
  for(const o of others){
   const os=panelSpec(o);
   for(const [cand,line] of [[o.x,o.x],[o.x-os.w/2+ms.w/2,o.x-os.w/2]] as const){const d=Math.abs(cx-cand);if(d<bx){bx=d;x=cand;g[0]={x:line};}}
   for(const [cand,line] of [[o.y,o.y],[o.y-os.h/2+ms.h/2,o.y-os.h/2]] as const){const d=Math.abs(cy-cand);if(d<by){by=d;y=cand;g[1]={y:line};}}
  }
  return {x,y,g:g.filter(Boolean)};
 }
 function rotateDevice(id:string){
  const target=at(board,id);if(!target)return;
  const members=new Set(stackChain(board,target.id).map(m=>m.id));
  const nextYaw=((target.yaw??0)+45)%360;
  update({...board,devices:board.devices.map(x=>members.has(x.id)?{...x,yaw:nextYaw}:x)},`Rotated ${target.name} to ${nextYaw}° (visible on 3D bench; click 3D view for full 360° orbit).`,true);
 }

 const BASE_W=1120,BASE_H=520,RAIL=22,RACK_W=rackFaceW('orv3')+RAIL*2,RACK_GAP=200,RACK_TOP=80;
 const TRAY_Y=RACK_TOP-62;
 const uhOf=(r:BoardRack)=>rackUnitH(r.standard),fwOf=(r:BoardRack)=>rackFaceW(r.standard);
 const rackX0=(r:BoardRack,i:number)=>rackX(i)+(RACK_W-(fwOf(r)+RAIL*2))/2;
 /* 0U PDUs: vertical strips in the rack's rear side channels. `side` is as seen from the rear (where they are worked on):
    left = feed A, right = feed B; the front elevation mirrors them. Drawn at true length (AP8868 = 1,829 mm). */
 const ZERO_U_MM=1829,isZeroUDev=(d:Pick<Device,'modelKey'|'zeroU'>)=>Boolean(d.zeroU)||ZERO_U_MODELS.has(d.modelKey??'');
 // 0U side-channel widths: AP8868 PDU 56 mm; PatchRunner 2 vertical managers 152 / 254 mm (full rack height).
 const zeroUWmm=(d:Device)=>d.modelKey==='vcm-10in'?254:d.modelKey==='vcm-6in'?152:56,zeroUHmm=(d:Device)=>d.modelKey?.startsWith('vcm-')?1e9:ZERO_U_MM;
 /** [x, y] scale that draws the strip at its real 56 × 1,829 mm in this rack's units (the panel art is not to scale). */
 const zeroUScale2=(r:BoardRack,d:Device):[number,number]=>{const ps=panelSpec(d),mmU=(r.standard==='orv3'?48:44.45)/uhOf(r);return [zeroUWmm(d)/mmU/(ps.w||44),Math.min(r.units*uhOf(r),zeroUHmm(d)/mmU)/(ps.h||600)];};
 const zeroUScale=(r:BoardRack,d:Device)=>zeroUScale2(r,d)[1];
 const zeroUSideAt=(r:BoardRack,i:number,cx:number):'left'|'right'=>{const mid=rackX0(r,i)+(fwOf(r)+RAIL*2)/2,left=cx<mid;return dcSide==='rear'?(left?'left':'right'):(left?'right':'left');};
 const zeroUX=(r:BoardRack,i:number,side:'left'|'right',d:Device)=>{const w=panelSpec(d).w*zeroUScale2(r,d)[0],visLeft=dcSide==='rear'?side==='left':side==='right';return visLeft?rackX0(r,i)-w/2-4:rackX0(r,i)+fwOf(r)+RAIL*2+w/2+4;};
 /** Feed check for moving a 0U PDU: does any device end up with every PSU cord on the same feed? */
 function zeroUFeedWarning(b:Board,pduId:string,side:'left'|'right'):string{
  const feedOf=(id:string)=>{const d=at(b,id);if(!d)return '';return id===pduId?(side==='left'?'A':'B'):d.zeroU?(d.zeroU.side==='left'?'A':'B'):/(^|[^a-z])b([^a-z]|$)|feed\s*b|-b$/i.test(d.name)?'B':'A';};
  const pdus=new Set(b.devices.filter(d=>isZeroUDev(d)||/^pdu-/.test(d.modelKey??'')).map(d=>d.id)),per=new Map<string,Set<string>>(),count=new Map<string,number>();
  for(const c of serviceCables(b)){if(c.media!=='power')continue;const [pdu,dev]=pdus.has(c.a.device)?[c.a.device,c.b.device]:pdus.has(c.b.device)?[c.b.device,c.a.device]:['',''];if(!pdu)continue;if(!per.has(dev))per.set(dev,new Set());per.get(dev)!.add(feedOf(pdu));count.set(dev,(count.get(dev)??0)+1);}
  const bad=[...per].filter(([dev,f])=>(count.get(dev)??0)>=2&&f.size===1).map(([dev])=>at(b,dev)?.name).filter(Boolean);
  return bad.length?`Feed check: ${bad.slice(0,3).join(', ')}${bad.length>3?'…':''} would have every PSU on feed ${side==='left'?'A':'B'} — no A/B redundancy.`:'';
 }
 // v37 DC-3: racks stand in the shared floor-layout order (hall, row, position: src/dc/placement.ts), titled "B01 · Compute rack 01"
 const rackLay=useMemo(()=>{try{return view==='dc'&&board.racks.length?rackLayout(board):null;}catch{return null;}},[view,board.racks,board.sites]); // eslint-disable-line react-hooks/exhaustive-deps
 const rackSlot=useMemo(()=>{const o=rackLay?.order;return board.racks.map((r,i)=>{const k=o?o.indexOf(r.id):-1;return k<0?i:k;});},[rackLay,board.racks]);
 const rackX=(i:number)=>60+(rackSlot[i]??i)*(RACK_W+RACK_GAP);
 const rackTitle=(id:string)=>rackLay?.racks.get(id)?.label??rackLabel(board,id);
 const ZMIN=()=>view==='dc'?.06:board.devices.length<=400?.07:.16,ZMAX=6; /* v76, v77.2: a map of up to a few hundred devices has to fit the screen (a rack drawn as one tall column does not at .16); beyond that, showing every device at once costs seconds (map-labels.py, bigworld.py) */
 /** zoom buttons / keys: centre-anchored, a 180 ms ease on the compositor layer, one commit */
 function zoomMap(factor:number){if(diagramShownRef.current){cameraApi.current?.zoom(factor);return;}const b=camBox(),target=camLive.current?.glide&&camTw.current?pendingGlide.current??camNow():camNow();
  const to=zoomAt(target,b,factor,b.W/2,b.H/2,ZMIN(),ZMAX);pendingGlide.current=to;glideCamera(to,180);}
 const pendingGlide=useRef<Cam|null>(null),sheetSnapRef=useRef<'peek'|'half'|'full'>('half');

 const siteFit=useRef<{ids:string[];until:number;instant?:boolean;view:'network'|'dc';siteId?:string}|null>(null);
 const liveMap=()=>({w:diagram.current?.clientWidth||mapSize.w,h:diagram.current?.clientHeight||mapSize.h});
 function fitMap(only?:readonly string[],opt?:{maxZoom?:number;/** land at once: the map's box itself just changed size, so there is nothing to glide from */instant?:boolean}){
  if(diagramShownRef.current&&diagramFit.current){diagramFit.current();return;}
  const mapSize=liveMap(); /* the box as it is now: the state copy is a render behind while a panel opens */
  const arrival=siteFit.current?.view===view&&Date.now()<siteFit.current.until?siteFit.current:undefined;
  const sf=arrival?.ids;
  const keep=Array.isArray(only)&&only.length?new Set(only):sf?.length?new Set(sf):undefined;
  const outl=view==='network'&&Boolean(board.sites?.length); /* v44: leave room for the site outline label above the gear */
  // Opening an empty building from World frames solely that building's drop zone, even when other devices exist elsewhere on the board
  const emptyTarget=view==='network'&&arrival?.siteId&&!keep?siteFramesRef.current.find(f=>f.site.id===arrival.siteId&&f.empty):undefined;
  const boxes=emptyTarget?[[emptyTarget.bounds.x0-24,emptyTarget.bounds.y0-24,emptyTarget.bounds.x1+24,emptyTarget.bounds.y1+24]]
   :board.devices.filter(v=>!keep||keep.has(v.id)).map(v=>{const [x,y]=nodeCoords(v),s=panelSpec(v),[kx,ky]=devScale2(v),w=s.w*kx,h=s.h*ky;return [x-w/2-20-(outl&&v.site?14:0),y-h/2-(v.kind==='power'||h>w*1.6?64:30)-(outl&&v.site?92:0),x+w/2+20,y+h/2+70];});
  if(view==='dc')board.racks.forEach((r,i)=>{if(arrival?.siteId&&r.site!==arrival.siteId&&!board.devices.some(d=>keep?.has(d.id)&&d.rack===r.id))return;boxes.push([rackX(i)-30,TRAY_Y-96,rackX(i)+RACK_W+110,RACK_TOP+r.units*uhOf(r)+24]);});
  // Include empty World building outlines when fitting the whole 2D map
  if(view==='network'&&!emptyTarget&&!keep&&siteFramesRef.current.length){
   for(const f of siteFramesRef.current)if(f.empty)boxes.push([f.bounds.x0-24,f.bounds.y0-24,f.bounds.x1+24,f.bounds.y1+24]);
  }
  if(!boxes.length){glideCamera({x:0,y:0,zoom:1});return;}
  /* v77.2: names keep their size on screen, so in map units they grow as the map zooms out: a first pass gives the zoom, the next ones make room for
     the names at that zoom (the two ISP routers of the Dual ISP lab lost theirs above the edge) */
  const named=view==='network'&&!emptyTarget?board.devices.filter(v=>!keep||keep.has(v.id)):[],stacked=new Set(board.devices.flatMap(v=>v.stackOn?[v.id,v.stackOn]:[])),body=boxes.slice(),
   chars=(v:Device)=>{const p=plannedNameOf(v);return v.name.length+(p&&p!==v.name?p.length+3:0)+(stacked.has(v.id)?12/* · stack 1/2 */:0);};
  let fitTo:Cam={x:0,y:0,zoom:1},railGap=0;
  for(let pass=0;pass<(named.length?5:1);pass++){
  if(pass){const k=Math.min(mapSize.w*fitTo.zoom/BASE_W,mapSize.h*fitTo.zoom/BASE_H),sc=k>1.5?1.5/k:k<.95?Math.min(mapSize.w<=600?3.6:2.7,1/k):1;
   boxes.length=0;boxes.push(...body);
   for(const v of named){const [x,y]=nodeCoords(v),s=panelSpec(v),[kx,ky]=devScale2(v),w=s.w*kx,h=s.h*ky,low=labelPlace.get(v.id)==='bottom';boxes.push([x-w/2,low?y:y-h/2-12-29*sc/* its line, and one more: a name a cable crosses moves up a line */,x-w/2+(24+chars(v)*6.6)*sc,low?y+h/2+8+15*sc:y]);}}
  const minX=Math.min(...boxes.map(b=>b[0])),minY=Math.min(...boxes.map(b=>b[1])),maxX0=Math.max(...boxes.map(b=>b[2])),maxY0=Math.max(...boxes.map(b=>b[3]));
  // Keep gear clear of the tool rail and, when the build guide is docked on the left, of the guide too.
  // v37 UX-14: on a phone the guide is a bottom sheet — no left inset; fit above the sheet instead
  const phone=mapSize.w<=600,sheetUp=phone&&Boolean(buildGuide||howto||careerOpen||failOpen||plannerOpen);
  const leftInset=0,padL=leftInset&&mapSize.w>leftInset+300?(maxX0-minX)*leftInset/(mapSize.w-leftInset):0;
  const railPx=!phone&&!leftInset&&view==='dc'?64:0,padRail=railPx&&mapSize.w>railPx+300?(maxX0-minX)*railPx/(mapSize.w-railPx):0; /* v37 N4: keep rack A01 clear of the tool rail */
  /* the network map: gear at the far left never lies under the tool rail (only a wide lab comes that close) */
  if(pass&&view==='network'){const k=Math.min(mapSize.w*fitTo.zoom/BASE_W,mapSize.h*fitTo.zoom/BASE_H),r=document.querySelector('main.builder .tool-rail')?.getBoundingClientRect(),o=diagram.current?.getBoundingClientRect(),
    edge=r&&o&&r.height>r.width&&r.left<o.left+60?r.right-o.left+8:0;if(edge&&(railGap||mapSize.w/2+(minX-fitTo.x-BASE_W/fitTo.zoom/2)*k<edge))railGap=Math.max(railGap,edge/k);}
  const left=minX-Math.max(railGap,show2D?60:30)-padL-padRail;
  const minYf=minY-(phone?(maxY0-minY)*.22+24:dockShown?30:16)-(keep&&keep.size>1&&!phone?(maxY0-minY)*64/Math.max(200,mapSize.h-64)+24:0) /* v48 QA P2-2: room for the selection bar (≈64 px on screen) above the framed group's name plates */; // phone: the tool rail sits over the top strip · v46 QA P2-15: a framed group gets room for the selection bar above it
  // Keep gear clear of floating panels on the right and the legend/guide at the bottom.
  /* v48: a docked Mission Guide, PlacePanel or BootcampPanel (right dock > 720px; bottom sheet <= 720px) is measured so all framed gear stays 100% clear & clickable */
  const bcEl=document.querySelector<HTMLElement>('main.builder .bc-panel:not(.is-folded)');
  const bcIsSheet=Boolean(bcEl&&bcEl.offsetParent&&window.innerWidth<=720);
  const dockEl=!phone?document.querySelector<HTMLElement>('main.builder :is(.mission-host,.place-host:not(.is-folded)'+(bcIsSheet?'':',.bc-panel:not(.is-folded)')+')'):null,dockW=dockEl&&dockEl.offsetParent?Math.round(dockEl.getBoundingClientRect().width)+16:0;
  const rightInset=!phone?Math.max(dockW,(guideOpen||plannerOpen||simMode==='simulation'||howto||buildGuide)?400:0):0;
  const padX=rightInset&&mapSize.w>rightInset+200?(maxX0-left)*rightInset/(mapSize.w-rightInset):0;
  // Data Center: fit the rack elevation to the height (legend/tray margins are not needed there), so U labels stay readable.
  // (DC: keep the rack bottoms above the model tray / toast strip at the bottom of the canvas)
  const bcSheetFrac=bcIsSheet&&bcEl&&mapSize.h>120?Math.min(0.55,(bcEl.getBoundingClientRect().height+18)/mapSize.h):0;
  const maxY1=view==='dc'?maxY0+12+(maxY0-minY)*.12:maxY0+(maxY0-minY)*.16+50,botFrac=sheetUp?(buildGuide||howto?.3:sheetSnapRef.current==='peek'?.2:.55):bcSheetFrac;
  const maxX=maxX0+padX+40,maxY=botFrac?maxY1+(maxY1-minYf)*botFrac/(1-botFrac):maxY1;
  const spanW=Math.max(view==='dc'?320:phone?260:520,maxX-left),spanH=Math.max(280,maxY-minYf);
  // the viewBox is letterboxed into the stage: fit against the base area actually visible (a portrait phone shows far more height than BASE_H)
  const ar=mapSize.w>0&&mapSize.h>0?mapSize.h/mapSize.w:BASE_H/BASE_W,effW=ar<BASE_H/BASE_W?BASE_H/ar:BASE_W,effH=ar>BASE_H/BASE_W?BASE_W*ar:BASE_H;
  /* v48 re-check P1-5: a tour frame never magnifies the drawing past 1:1 on screen (no upscaled, blurry faceplates) — at most one map
     unit per pixel, so even a single device is framed with its neighbourhood */
  const oneToOne=mapSize.w>0?effW/mapSize.w:1;
  const z=Math.max(ZMIN(),Math.min(opt?.maxZoom!==undefined?Math.min(opt.maxZoom,oneToOne):1.6,Math.min(effW/spanW,effH/spanH)));
  const next={zoom:Number(z.toFixed(3)),x:Math.round((left+maxX)/2-(BASE_W/z)/2),y:Math.round((minYf+maxY)/2-(BASE_H/z)/2)},same=next.zoom===fitTo.zoom&&next.x===fitTo.x&&next.y===fitTo.y;fitTo=next;if(same)break;
  }
  lastFit.current=fitTo;if(siteFit.current?.instant&&sf){siteFit.current.instant=false;clearLive();setCam2d(fitTo);}else if(opt?.instant){window.cancelAnimationFrame(camTween.current);camTw.current?.cancel();camTw.current=null;clearLive();setCam2d(fitTo);}else glideCamera(fitTo);
 }
 const lastFit=useRef<Cam|null>(null);
 // v37 N14: opening / closing the bottom dock resizes the map — refit, unless the learner has moved the camera since the last fit
 const wsSigNow=layoutSig(ws)+(trayOpen?'':'|tc'),wsSeen=useRef(wsSigNow);
 // v38: a panel docked, floated, resized or collapsed changes the map's box — refit when the camera is still at the last fit
 useEffect(()=>{if(wsSeen.current===wsSigNow)return;wsSeen.current=wsSigNow;if(!show2D||!board.devices.length)return;const f=lastFit.current;if(f&&!(Math.abs(f.zoom-cam2d.zoom)<.002&&Math.abs(f.x-cam2d.x)<2&&Math.abs(f.y-cam2d.y)<2))return;const t=window.setTimeout(()=>fitRef.current(),140);return()=>window.clearTimeout(t);},[wsSigNow]); // eslint-disable-line react-hooks/exhaustive-deps
 const dockSig=!dockOpen?'':dockMode,dockSeen=useRef(dockSig);
 /* the map's new size arrives a render later (its observer): act on it then, or the fit is computed for the box that just went away */
 const dockMoved=useRef<{fit:boolean}|null>(null),dockRoom=(sig:string)=>sig==='minimized'||sig==='docked'?sig:''; /* closed and popped out take no room */
 useEffect(()=>{if(dockSeen.current!==dockSig){const same=dockRoom(dockSeen.current)===dockRoom(dockSig);dockSeen.current=dockSig;if(same||!show2D||!board.devices.length)return;const f=lastFit.current;
   dockMoved.current={fit:!f?!resume/* back from another screen with a camera that was not a fit: the learner's */:Boolean(camLive.current?.glide)||Math.abs(f.zoom-cam2d.zoom)<.002&&Math.abs(f.x-cam2d.x)<2&&Math.abs(f.y-cam2d.y)<2};return;}
  const m=dockMoved.current;if(!m)return;dockMoved.current=null; /* no time limit: on a slow computer the new size can take seconds to arrive */
  if(m.fit)fitRef.current(undefined,{instant:true});
  else if(dockShown&&dockTab==='console'&&cliDevId)keepOnMap(cliDevId); /* the learner's own camera is kept, but the device whose CLI just opened never ends up under the panel */
 },[dockSig,mapSize.h]); // eslint-disable-line react-hooks/exhaustive-deps
 /* with the panel open the map is wide and low: the Configure panel opening or closing beside it changes which side is the tight one, and a
    fitted map would lose its top row. Refit then too (after the double-click time), if the learner has not chosen the camera. */
 /* the selection toolbar dodges the devices where they were drawn last: after the camera or the map's box changed, place it once more on the new picture */
 useEffect(()=>{if(!pick||board.devices.length>300)return;const h=window.requestAnimationFrame(()=>setTbRemeasure(x=>x+1));return()=>window.cancelAnimationFrame(h);},[cam2d.x,cam2d.y,cam2d.zoom,mapSize.w,mapSize.h]); // eslint-disable-line react-hooks/exhaustive-deps
 /* Back from the Data Center the Configure panel is closed, so the map is wider and lower than the one this camera was fitted to. A camera
    the learner chose comes back untouched; a fit is a fit again. */
 const camWasFit=useRef(view==='network'?resume?.camFit??null:null);
 useEffect(()=>{const f=camWasFit.current,el=diagram.current;if(!f||!show2D||!el||mapSize.w!==el.clientWidth||mapSize.h!==el.clientHeight)return;camWasFit.current=null;
  if(Math.abs(f.w-mapSize.w)>2||Math.abs(f.h-mapSize.h)>2)fitRef.current(undefined,{instant:true});else lastFit.current=camRef.current;
 },[mapSize.w,mapSize.h]); // eslint-disable-line react-hooks/exhaustive-deps
 const mapW=useRef(mapSize.w),mapH=useRef(mapSize.h);
 /* wider (Configure closed): in the same paint, or the top device is off the map for a moment. Narrower: after the time a double-click takes. */
 useLayoutEffect(()=>{const was=mapW.current,low=mapH.current!==mapSize.h;mapW.current=mapSize.w;mapH.current=mapSize.h;const f=lastFit.current;if(was===mapSize.w&&!low/* …or the bottom panel was dragged taller */||dockSig!=='docked'||!show2D||!f)return;
  const go=()=>{const c=camRef.current,g=lastFit.current;if(g&&!camLive.current&&Math.abs(g.zoom-c.zoom)<.002&&Math.abs(g.x-c.x)<2&&Math.abs(g.y-c.y)<2)fitRef.current(undefined,{instant:true});};
  if(mapSize.w>was){go();return;}const t=window.setTimeout(go,330);return()=>window.clearTimeout(t);
 },[mapSize.w,mapSize.h,dockSig]); // eslint-disable-line react-hooks/exhaustive-deps
 /* while the panels around the map open or close, the selection toolbar would hop from spot to spot: it shows again once the map stands still */
 const [tbHold,setTbHold]=useState(false),opensSoon=Boolean(pick)&&!dockShown&&willOpen.current(pick)/* the click that selects also opens the CLI */,tbSeen=useRef(`${mapSize.w}x${mapSize.h}`);
 useLayoutEffect(()=>{const k=`${mapSize.w}x${mapSize.h}${opensSoon?'+':''}`;if(tbSeen.current===k)return;const narrower=mapSize.w<parseInt(tbSeen.current);tbSeen.current=k;setTbHold(true);const t=window.setTimeout(()=>setTbHold(false),narrower||opensSoon?420/* the refit after a narrower map waits for a double-click */:180);return()=>window.clearTimeout(t);},[mapSize.w,mapSize.h,opensSoon]);
 /* v44 QA P1-1: each workspace keeps its own 2D camera — 2D → Data Center → 2D comes back to the same viewBox (as 2D → 3D → 2D
    does); only a workspace seen for the first time, or a site just opened from the city, is fitted */
 const viewCams=useRef(resume?.viewCams??new Map<string,{x:number;y:number;zoom:number}>()),camView=useRef(view);
 /** the size of the map each workspace's camera was fitted to; none when the learner chose the camera */
 const viewFits=useRef(new Map<string,{w:number;h:number}>(resume?.camFit?[['network',resume.camFit]]:[]));
 const atFit=()=>{const f=lastFit.current,c=camRef.current;return Boolean(f&&Math.abs(f.zoom-c.zoom)<.002&&Math.abs(f.x-c.x)<2&&Math.abs(f.y-c.y)<2);};
 useEffect(()=>{const prev=camView.current;if(prev!==view){if(atFit())viewFits.current.set(prev,{w:mapSize.w,h:mapSize.h});else viewFits.current.delete(prev);viewCams.current.set(prev,camRef.current);camView.current=view;}
  const saved=viewCams.current.get(view),fresh=siteFit.current?.view===view&&Date.now()<siteFit.current.until;
  if(prev===view&&saved&&!fresh)return; // seeded synchronously; never replay it over a queued Open
  const t=window.setTimeout(()=>{if(!saved||fresh){fitMap();return;}
   /* a camera the learner chose comes back untouched; a fit is a fit again when the map's box is another one (the Configure panel closed beside the open CLI) */
   const f=viewFits.current.get(view),n=liveMap();setCam2d(saved);if(!f)return;if(Math.abs(f.w-n.w)>2||Math.abs(f.h-n.h)>2)fitRef.current(undefined,{instant:true});else lastFit.current=saved;},0);return()=>window.clearTimeout(t);},[view]);
 // Refit on a real rack-layout edit, not on navigation back to an already framed DC workspace.
 const rackSig=board.racks.map(r=>r.id+':'+r.units).join(','),rackSigSeen=useRef(rackSig);
 useEffect(()=>{const changed=rackSigSeen.current!==rackSig;rackSigSeen.current=rackSig;if(!changed||view!=='dc'||!rackSig)return;const t=window.setTimeout(()=>fitMap(),60);return()=>window.clearTimeout(t);},[rackSig,view]); // eslint-disable-line react-hooks/exhaustive-deps
 const simSeen=useRef(simMode);
 useEffect(()=>{if(simSeen.current===simMode)return;simSeen.current=simMode;if(!show2D||!board.devices.length)return;const tm=window.setTimeout(()=>fitRef.current(),60);return()=>window.clearTimeout(tm);},[simMode]);
 const fitRef=useRef(fitMap);fitRef.current=fitMap;
 // Frame only after the destination owns the stage. A 3D arrival must never call the 2D-only zoomToDevice.
 const worldWasVisible=useRef(worldMode);
 useEffect(()=>{const a=worldArrival,wasWorld=worldWasVisible.current;worldWasVisible.current=worldMode;
  if(worldMode){if(!wasWorld){siteFit.current=null;setWorldArrival(null);setWorldPlace(null);}return;}
  const currentView=view==='dc'?'datacenter':'network';
  if(worldPlace&&worldPlace.page!==currentView){siteFit.current=null;setWorldPlace(null);worldReturn.set(undefined);}
  if(!a)return;if(a.page!==currentView){setWorldArrival(null);return;}
  const actual=floorMode?'floor':view==='dc'?(three?'3d-racks':'2d-map'):(net3d?'3d-bench':'2d-map');if(a.surface!==actual){setWorldArrival(null);return;}
  const site=a.siteId?board.sites?.find(s=>s.id===a.siteId)?.name:undefined;
  const done=()=>{setWorldArrival(null);note(a.ids.length?`${site??'World'}: ${a.ids.length} device${a.ids.length===1?'':'s'} selected and framed.`:`Opened ${site??'workspace'}.`);};
  if(actual==='floor'){setWorldArrival(null);note(`Opened ${site??'the data center'} floor plan.`);return;}
  if(actual==='2d-map'){const f=requestAnimationFrame(()=>{fitRef.current(a.ids);done();});return()=>cancelAnimationFrame(f);}
  if(!a.ids.length){done();return;}
  const ac=new AbortController(),o={host:actual,signal:ac.signal};
  void (a.ids.length===1?tour.focusDevice(a.ids[0],o):tour.focusPath(a.ids,o)).then(r=>{if(ac.signal.aborted)return;if(r.ok)done();else{setWorldArrival(null);note('Selected in this workspace. Use Fit to frame the current view.');}});
  return()=>ac.abort();
 },[worldArrival,worldPlace,worldMode,view,net3d,three,floorMode]); // eslint-disable-line react-hooks/exhaustive-deps
 /** v36: the map owns its wheel (non-passive, so ctrl+wheel / trackpad pinch never zooms the page): proportional,
     cursor-anchored zoom; two-finger / sideways scroll pans; deltas coalesce into one paint per frame; one commit on settle. */
 const wheelEl=useRef<SVGSVGElement|null>(null),touchPts=useRef(new Map<number,{x:number;y:number}>()),pinch=useRef<{d0:number;c0:{x:number;y:number};cam0:Cam;org:{l:number;t:number}}|null>(null);
 useEffect(()=>{const sv=diagram.current;if(sv===wheelEl.current)return;const prev=wheelEl.current;wheelEl.current=sv;
  const W=(e:WheelEvent)=>{e.preventDefault();const svg=wheelEl.current;if(!svg)return;camTw.current?.cancel();camTw.current=null;pendingGlide.current=null;
   const L0=camLive.current;if(L0)L0.glide=false;
   const org=L0?.org??(()=>{const r=svg.getBoundingClientRect();return {l:r.left,t:r.top};})(); // untransformed origin, measured before the first paint
   const it=wheelIntent(e,window.innerHeight),b=camBox(),c=camNow();
   const next=it.kind==='zoom'?zoomAt(c,b,it.f,e.clientX-org.l,e.clientY-org.t,ZMIN(),ZMAX):panBy(c,b,it.dx,it.dy);
   setLive(next);if(camLive.current)camLive.current.org=org;
   const pd=panDrag.current;if(pd?.moved&&pd.lx!==undefined&&pd.ly!==undefined){pd.cam=next;pd.sx=pd.lx;pd.sy=pd.ly;} // a notch mid-drag: the drag continues from the zoomed camera
   scheduleSettle(220);};
  let gs=1;const GS=(e:Event)=>{e.preventDefault();gs=(e as unknown as {scale:number}).scale||1;};
  const GC=(e:Event)=>{e.preventDefault();const ge=e as unknown as {scale:number;clientX:number;clientY:number};const svg=wheelEl.current;if(!svg)return;const f=(ge.scale||1)/gs;gs=ge.scale||1;
   const org=camLive.current?.org??(()=>{const r=svg.getBoundingClientRect();return {l:r.left,t:r.top};})();setLive(zoomAt(camNow(),camBox(),f,ge.clientX-org.l,ge.clientY-org.t,ZMIN(),ZMAX));if(camLive.current)camLive.current.org=org;scheduleSettle(220);};
  if(prev){prev.removeEventListener('wheel',W as never);}
  if(sv){sv.addEventListener('wheel',W,{passive:false});sv.addEventListener('gesturestart',GS as never,{passive:false} as never);sv.addEventListener('gesturechange',GC as never,{passive:false} as never);}
  wheelCleanup.current=()=>{sv?.removeEventListener('wheel',W);sv?.removeEventListener('gesturestart',GS as never);sv?.removeEventListener('gesturechange',GC as never);};
 });
 const wheelCleanup=useRef<(()=>void)|null>(null);
 useEffect(()=>()=>{wheelCleanup.current?.();},[]);
 // typing while a gesture is live (CLI open beside the map) counts as activity: the camera commits once both pause
 useEffect(()=>{const k=()=>{if(camLive.current)markInput();};window.addEventListener('keydown',k,{capture:true,passive:true});return()=>window.removeEventListener('keydown',k,{capture:true});},[]); // eslint-disable-line react-hooks/exhaustive-deps
 // the whole map stage swallows ctrl+wheel (pinch), so a pinch that starts over a map overlay never page-zooms
 useEffect(()=>{const h=(e:WheelEvent)=>{if((e.ctrlKey||e.metaKey)&&(e.target as Element|null)?.closest?.('.map-stage'))e.preventDefault();};window.addEventListener('wheel',h,{passive:false});return()=>window.removeEventListener('wheel',h);},[]);

 function mount(){if(!d)return;const why=mountIssue(board,d,placement,Number(unit));if(why)return note(why);const tip=mountWarning(board,d,placement,Number(unit));patch(d.id,{rack:placement,unit:placement?Number(unit):1},placement?`${tip?tip+' ':''}Mounted ${d.name} at U${unit}. Existing cables still connect to its ports.`:`${d.name} moved off-rack.`);}
 /** Rack slot under a device-center point in Data Center map coordinates. */
 /** Desktop unit over a rack: the nearest shelf in that rack (by height on the elevation) and the U it would stand in. */
 function shelfTarget(dev:Device,r:BoardRack,cy:number,b:Board):{shelf:string;unit:number;why:string}|undefined{
  const shelves=b.devices.filter(s=>s.rack===r.id&&isShelf(s));if(!shelves.length)return undefined;
  const yOf=(u:number)=>RACK_TOP+(r.units-u+.5)*uhOf(r),top=(s:Device)=>s.unit+deviceUnits(s);
  const s=[...shelves].sort((a,c)=>Math.abs(yOf(top(a))-cy)-Math.abs(yOf(top(c))-cy))[0];
  const r2=placeOnShelf(b,dev.id,s.id),why=r2.board?'':(b.devices.some(x=>x.id===dev.id)?r2.reason:mountIssue(b,{...dev,rack:r.id,unit:top(s),shelfU:shelfUnitsFor(dev)},r.id,top(s)));
  return {shelf:s.id,unit:top(s),why};
 }
 function rackTarget(dev:Device,cx:number,cy:number,b:Board):{i:number;unit:number;why:string;side?:'left'|'right';shelf?:string}|null{
  const i=b.racks.findIndex((_,k)=>cx>=rackX(k)-10&&cx<=rackX(k)+RACK_W+10);if(i<0)return null;
  const u=deviceUnits(dev),r=b.racks[i];if(isZeroUDev(dev)){const want=zeroUSideAt(r,i,cx),holder=(sd:'left'|'right')=>b.devices.find(x=>x.id!==dev.id&&x.rack===r.id&&x.zeroU?.side===sd),other=want==='left'?'right':'left';
   // Default to the free channel: the one under the cursor, else the other side; refuse only when both are full.
   const side=!holder(want)?want:!holder(other)?other:want,taken=holder(side);return {i,unit:1,side,why:taken?`Both side channels of ${r.name} are full (${holder('left')?.name} on A, ${holder('right')?.name} on B).`:''};}if(!u||(dev.shelfU&&!deviceUnits({...dev,shelfU:undefined}))){const sh=shelfTarget(dev,r,cy,b);if(sh)return {i,unit:sh.unit,shelf:sh.shelf,why:sh.why};return {i,unit:1,why:`${dev.name} is a desktop unit: it stands on a rack shelf. Add a 1U vented cantilever shelf to ${r.name} (Racks tab), then drop ${dev.name} just above it.`};}
  const topIndex=Math.round((cy-u*uhOf(r)/2-RACK_TOP)/uhOf(r)),unit=Math.max(1,Math.min(r.units-u+1,r.units-topIndex-u+1));
  return {i,unit,why:mountIssue(b,dev,r.id,unit)||depthFit(dev,r).refuse};
 }
 function rackSlotAt(dev:Device,cx:number,cy:number,b:Board):{rack:string;unit:number;side?:'left'|'right';shelf?:string}|string|null{
  const i=b.racks.findIndex((_,k)=>cx>=rackX(k)-10&&cx<=rackX(k)+RACK_W+10);
  if(i<0)return null;
  if(isZeroUDev(dev)){const t=rackTarget(dev,cx,cy,b);if(!t)return null;return t.why||{rack:b.racks[t.i].id,unit:1,side:t.side};}
  if(!deviceUnits({...dev,shelfU:undefined})){const t=rackTarget(dev,cx,cy,b);if(!t)return null;return t.why||{rack:b.racks[t.i].id,unit:t.unit,shelf:t.shelf};}
  const u=deviceUnits(dev);if(!u)return `${dev.name} is not rack-mountable; it stays on the staging bench.`;
  const r=b.racks[i],topIndex=Math.round((cy-u*uhOf(r)/2-RACK_TOP)/uhOf(r));
  const unit=Math.max(1,Math.min(r.units-u+1,r.units-topIndex-u+1));
  const why=mountIssue(b,dev,r.id,unit)||depthFit(dev,r).refuse;return why||{rack:r.id,unit};
 }
 function dropInRack(id:string,cx:number,cy:number){
  const dev=at(board,id);if(!dev)return;
  const slot=rackSlotAt(dev,cx,cy,board);
  if(slot===null){if(dev.rack)patch(id,{rack:'',unit:1,zeroU:undefined},`${dev.name} moved to the staging bench (not racked). Its cables stay connected.`);return;}
  if(typeof slot==='string'){note(slot);return;}
  if(slot.shelf){const r1=placeOnShelf(board,id,slot.shelf),sh=at(board,slot.shelf);if(!r1.board){note(r1.reason);return;}update(r1.board,`${dev.name} stands on ${sh?.name??'the shelf'} in ${board.racks.find(x=>x.id===slot.rack)?.name} (U${slot.unit}). Keep its vents clear and strap the power brick to the shelf.`);setSettle(id);return;}
  if(slot.side){const r0=board.racks.find(x=>x.id===slot.rack)!,fw=zeroUFeedWarning(board,id,slot.side);patch(id,{rack:slot.rack,unit:1,zeroU:{side:slot.side}},`Mounted ${dev.name} 0U in the ${slot.side==='left'?'left rear channel (feed A)':'right rear channel (feed B)'} of ${r0.name}.${fw?' '+fw:''}`);setSettle(id);return;}
  const u=deviceUnits(dev),r=board.racks.find(x=>x.id===slot.rack)!;
  patch(id,{rack:slot.rack,unit:slot.unit},`${(t=>t?t+' ':'')(mountWarning(board,dev,slot.rack,slot.unit))}Mounted ${dev.name} in ${r.name} at U${slot.unit}${u>1?`–U${slot.unit+u-1}`:''}. Its cables stay connected.`);setSettle(id);
 }
 function autoRack(){
  if(!board.racks.length)return note('Add a rack first.');
  let next=board,placed=0;
  for(const dev of board.devices){
   const u=deviceUnits(dev);if(!u||next.racks.some(r=>r.id===dev.rack))continue;
   outer:for(const r of next.racks)for(let unit=r.units-u+1;unit>=1;unit--){
    if(!mountIssue(next,dev,r.id,unit)){next={...next,devices:next.devices.map(v=>v.id===dev.id?{...v,rack:r.id,unit}:v)};placed++;break outer;}
   }
  }
  update(next,placed?`Racked ${placed} device${placed===1?'':'s'} top-down. Drag any of them to change the rack unit.`:'Nothing to rack: staged gear is already racked, not rack-mountable, or the racks are full.');
 }
 function quickRack(std:'eia19'|'orv3'='eia19',units?:number){if(board.racks.length>=12)return note('Up to 12 racks.');const n=`${std==='orv3'?'ORv3':'Rack'} ${String.fromCharCode(65+board.racks.length)}`,u=units??(std==='orv3'?24:42);update({...board,racks:[...board.racks,{id:key(),name:n,units:u,...(std==='orv3'?{standard:'orv3' as const}:{})}]},`Added ${n} (${u}${std==='orv3'?' OU Open Rack V3, 21-inch bay':'U, 19-inch'}). Next: rack PDUs on the A and B feeds, then mount gear from the palette or staging bench (heaviest lowest), then cable.`);}
 function addDevice(k:Kind,pos?:{x:number;y:number},model?:string,diagramPos?:{x:number;y:number}):string|undefined{
  if(board.devices.length>=MAX_DEVICES){note(`The lab supports up to ${MAX_DEVICES} devices per workspace.`);return;}
  const x=make(k,board.devices.length);
  x.name=newDeviceName(board,k,model??(k===kind?modelChoice:applianceModels[k][0].key));
  const m=model??(k===kind?modelChoice:applianceModels[k][0].key);
  if(isApplianceModel(k,m))x.modelKey=m;
  // Like IOS-XE and Packet Tracer, a new router's interfaces start administratively down.
  if(k==='router')x.disabled=[...ports(x)];
  if(k==='switch'&&m.startsWith('reference:')){x.reference=m.slice(10) as Reference;x.modelKey=undefined;}
  if(pos){x.x=Math.round(Math.max(MIN_X,Math.min(MAX_X,pos.x))/11)*11;x.y=Math.round(Math.max(MIN_Y,Math.min(MAX_Y,pos.y))/11)*11;}
  else{
   // Fill the first free spot in a readable grid, using each panel's real size so tall gear never overlaps.
   const box=(v:Device,cx:number,cy:number)=>{const ps=panelSpec(v);return [cx-ps.w/2-30,cy-ps.h/2-34,cx+ps.w/2+30,cy+ps.h/2+30];};
   const taken=board.devices.map(v=>box(v,v.x,v.y));
   for(let i=0;i<4000;i++){
    const top=(()=>{try{const h=panelSpec(x).h;return h>300?h/2+70:120;}catch{return 120;}})(),px=300+(i%3)*400,py=Math.max(120,top)+Math.floor(i/3)*60,b=box(x,px,py);
    if(!taken.some(t=>b[0]<t[2]&&b[2]>t[0]&&b[1]<t[3]&&b[3]>t[1])){x.x=px;x.y=py;break;}
   }
  }
  // v33: clicking a tray card in Data Center mounts the gear in the selected device's rack (else the first rack):
  // 0U PDUs take the free side channel (A left, B right), everything else the highest free U that fits
  if(view==='dc'&&!pos&&board.racks.length){const sr=(pick&&at(board,pick)?.rack)||board.racks[0].id,r=board.racks.find(q=>q.id===sr)!;
   if(isZeroUDev(x)){const held=(sd:'left'|'right')=>board.devices.some(v=>v.rack===r.id&&v.zeroU?.side===sd),side=!held('left')?'left':!held('right')?'right':undefined;
    if(side){x.rack=r.id;x.unit=1;x.zeroU={side};x.name=`PDU ${side==="left"?"A":"B"}${board.devices.filter(v=>v.zeroU?.side===side).length+1}`;}}
   else if(deviceUnits(x)){for(let u=r.units-deviceUnits(x)+1;u>=1;u--){if(!mountIssue(board,x,r.id,u)&&!depthFit(x,r).refuse){x.rack=r.id;x.unit=u;break;}}}}
  if(view==='dc'&&pos){const slot=rackSlotAt(x,pos.x,pos.y,board);if(typeof slot==='string')note(slot);else if(slot){x.rack=slot.rack;x.unit=slot.unit;if(slot.shelf){x.shelfU=shelfUnitsFor(x);}if(slot.side){x.zeroU={side:slot.side};x.name=`PDU ${slot.side==='left'?'A':'B'}${board.devices.filter(v=>v.zeroU?.side===slot.side).length+1}`;}}}
  // Assign automatically to the building outline dropped into (or the active World building when clicking + Add inside one)
  const targetSite=view==='network'&&(board.sites?.length??0)>0?(pos?siteFrameAtPoint(siteFramesRef.current,x.x,x.y)?.site:(() => {const sid=worldReturn.get()?.siteId??activePlace?.siteId;return sid?board.sites?.find(s=>s.id===sid):undefined;})()):undefined;
  let nextBoard:Board={...board,devices:[...board.devices,x]};
  if(diagramShownRef.current&&diagramPositions.current||diagramPos)nextBoard.diagramLayout={...(diagramPositions.current?Object.fromEntries(diagramPositions.current):board.diagramLayout),...(diagramPos?{[x.id]:{x:Math.round(diagramPos.x),y:Math.round(diagramPos.y)}}:{})};
  if(targetSite)nextBoard=assignDeviceByDrop(nextBoard,x.id,targetSite.id).board;
  update(nextBoard,`${familyOf(x)==='ios-rt'?'Router interfaces start shut down, as on real IOS-XE — use no shutdown (Config tab or CLI). ':''}Added ${x.name}${targetSite?` in ${targetSite.name} (synced to World)`:''}${x.rack?` in ${board.racks.find(r=>r.id===x.rack)?.name} ${x.zeroU?`0U in the ${x.zeroU.side==='left'?'left rear channel (feed A)':'right rear channel (feed B)'}`:x.shelfU?`at U${x.unit}, standing on the shelf below (keep its vents clear)`:`at U${x.unit}`}`:''}. ${board.devices.length?'Drag from one of its port dots to another device to cable it.':'Add a second device, then drag between port dots to cable them.'}`);
  setPick(x.id);setConfigPort('');setChassisOpen(false);setPlacement('');setUnit('1');setFocus(null);
  // v33 (B9): the new device is selected, brought into view if it landed off-screen, and pulses once
  if(!pos&&view==='network'&&!diagramShownRef.current){setSettle(x.id);const w=BASE_W/cam2d.zoom,h=BASE_H/cam2d.zoom,ps=panelSpec(x);
   // the smallest pan that brings it fully into view (keeps as much of the current view as possible)
   const m=40,dx=x.x-ps.w/2-m<cam2d.x?x.x-ps.w/2-m-cam2d.x:x.x+ps.w/2+m>cam2d.x+w?x.x+ps.w/2+m-(cam2d.x+w):0,dy=x.y-ps.h/2-m<cam2d.y?x.y-ps.h/2-m-cam2d.y:x.y+ps.h/2+m>cam2d.y+h?x.y+ps.h/2+m-(cam2d.y+h):0;
   if(dx||dy){if(board.devices.length<12)window.setTimeout(()=>fitRef.current(),30); /* small boards: fit everything */else glideCamera({zoom:cam2d.zoom,x:Math.round(cam2d.x+dx),y:Math.round(cam2d.y+dy)});}}
  return x.id;
 }
 function add(){addDevice(kind);setTool('device');}

 function addOnTopOf(targetId:string){
  const target=at(board,targetId);if(!target)return;
  if(board.devices.length>=MAX_DEVICES)return note(`The lab supports up to ${MAX_DEVICES} devices per workspace.`);
  const nextDev=make(target.kind,board.devices.length);
  if(target.reference&&nextDev.kind==='switch')nextDev.reference=target.reference;
  else if(target.modelKey)nextDev.modelKey=target.modelKey;
  const withDev:Board={...board,devices:[...board.devices,nextDev]};
  const res=view==='dc'&&target.rack?stackAboveInRack(withDev,nextDev.id,stackChain(board,target.id).at(-1)!.id):placeOnStack(withDev,nextDev.id,target.id);
  setUndoBoard(null);
  update(res.board,res.message);
  setPick(nextDev.id);
  const placed=at(res.board,nextDev.id);
  setPlacement(placed?.rack||'');setUnit(String(placed?.unit||1));
 }

 function rack(){const n=rackName.trim()||`Rack ${board.racks.length+1}`;if(board.racks.length>=12||!Number.isInteger(height)||height<6||height>48)return note('Use 6–48 U, with a maximum of 12 racks.');update({...board,racks:[...board.racks,{id:key(),name:n,units:height}]},'Added '+n+'. Select a rack-mountable device to choose its starting unit or stack.');setRackName('');}
 const CABLE_TYPE_KEYS=Object.keys(CABLE_TYPES);
 /** Where a floating picker opens: beside the port when it is on screen, else near the top of the map. */
 function portScreen(e:Endpoint){const r=document.querySelector(`[data-port="${CSS.escape(`${e.device}:${e.port}`)}"]`)?.getBoundingClientRect()??document.querySelector(`[data-device="${CSS.escape(e.device)}"]`)?.getBoundingClientRect(),m=mapStage.current?.getBoundingClientRect();
  return r&&r.width&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth?{x:r.left+r.width/2,y:r.top+r.height/2}:m?{x:m.left+m.width/2-200,y:m.top+90}:undefined;}
 function openPicker(q:PickerRequest){dismissHoverNow();clearMagSnap();setPortPick(null);setCtx(null);const p=portScreen(q.end);setModPick({...q,...(p?{at:p}:{})});note(`${endpointLabel(board,q.end)}: fit the module, then the cable.`);}
 /** Manual mode: this cage is not ready for the cable, so the picker opens and the cable stays in hand. */
 function needsModule(e:Endpoint,type:CableType,peer?:Endpoint|null):boolean{if(getFitMode()!=='manual')return false;const n=fitNeed(board,e,type,peer);if(!n)return false;openPicker({end:e,type,peer:peer??null});note(needText(board,n,type));return true;}
 const seatsText=(optic?:string)=>optic&&(getFitMode()==='auto'||isCableEnd(optic))?` (seats ${seatedPhrase(optic as never)})`:'';
 /** Take a cable and start it at a port. In manual mode the port's module has to be there first. */
 function takeCable(type:CableType,e:Endpoint){setAutoCable(undefined);setHeldOptic(null);setModPick(null);setCablePt(null);const acc=acceptsCable(board,e,type);if(!acc.ok){note(acc.reason);return;}
  const held=pendingCable?.type===type&&pendingCable.original?{original:pendingCable.original}:{};if(needsModule(e,type)){setPendingCable({...held,type,from:null});return;}setPendingCable({...held,type,from:e});note(`${CABLE_TYPES[type].label} plugged into ${endpointLabel(board,e)}. Now click the far-end port.`);}
 const cablePlug=()=>getFitMode()==='manual'?manualPlug:plugCable;
 /** Move one end of a fitted cable. In manual mode an empty cage opens the picker, which finishes the move. */
 function replugCable(id:string,end:'a'|'b',to:Endpoint){const c=board.cables.find(x=>x.id===id),r=applyCableAction(board,id,{kind:'replug',end,to},cablePlug());if(r.need&&c?.type)openPicker({end:r.need.end,type:c.type,peer:end==='a'?c.b:c.a,replug:{id,end}});return r;}
 /** The picker's cable button: finish the link when the other end is known, else start it here. */
 function plugFromPicker(type:CableType,e:Endpoint){if(modPick?.replug){const r=replugCable(modPick.replug.id,modPick.replug.end,e);setCableMsg(r.reason);if(r.board){setModPick(null);setReplug(null);setDiagramPortDevice('');if(r.board!==board)update(r.board,r.reason);}else note(r.reason);return;}
  const other=pendingCable?.from&&pendingCable.from.device!==e.device?pendingCable.from:modPick?.peer;
  if(!other){takeCable(type,e);return;}const r=manualPlug(board,other,e,type);if(r.need){if(!pendingCable)setPendingCable({type,from:null});openPicker({end:r.need.end,type,peer:sameEndpoint(r.need.end,e)?other:e});return;}
  if(!r.board){note(r.reason);return;}const orig=pendingCable?.original,done=orig?reconnectCarriedCable(board,r.board,orig,other):r.board;setModPick(null);setPendingCable(null);setCablePt(null);clearMagSnap();update(done,`Connected ${endpointLabel(board,other)} ↔ ${endpointLabel(board,e)} with ${CABLE_TYPES[type].label}.`);select(e.device);}
 /** Seat or remove through the hands-on bench, then come back to the picker for the next step. */
 function pickerSwap(e:Endpoint,to:string){const dv=at(board,e.device);if(!dv||!modPick)return;pickAfter.current=modPick;setModPick(null);opticSwap(dv,e.port,to,true);} /* no part number: the switch's own coded module, as Automatic fits. A generic one would trip the vendor lock. */
 function benchDone(){setSwapJob(null);const q=pickAfter.current;pickAfter.current=null;if(q)setModPick(q);}
 /** The module in hand goes into a cage: the one clicked, or the first free cage it fits on the device clicked. */
 function seatHeld(kind:string,id:string,port?:string){const dv=at(board,id);if(!dv)return;const p=port??ports(dv).find(x=>opticFit(dv,x,kind).ok&&!cableAt(board,{device:id,port:x}));
  if(!p){note(`${dv.name} has no free cage for ${moduleName(kind)}.`);return;}const f=opticFit(dv,p,kind);if(!f.ok){note(f.why);setPortFlash({e:{device:id,port:p},why:f.why,n:Date.now()});return;}
  setHeldOptic(null);setOptTarget('');opticSwap(dv,p,kind,true,trayBrand==='host'?undefined:modulesForKind(kind,panelSpec(dv).brand).find(m=>m.brand===trayBrand)?.pn);}
 function moduleTileProps(kind:string){const arm=()=>{if(heldOptic===kind){setHeldOptic(null);note('Module put back in the tray.');return;}setPendingCable(null);setAutoCable(undefined);setFocus(null);setHeldOptic(kind);note(`Holding ${moduleName(kind)}: click a cage to fit it (Esc puts it back).`);};return {
  onPointerDown:(e:React.PointerEvent<HTMLButtonElement>)=>{if(e.button!==0)return;moduleDrag.current={kind,pid:e.pointerId,sx:e.clientX,sy:e.clientY,moved:false};try{e.currentTarget.setPointerCapture(e.pointerId);}catch{/* synthetic */}},
  onPointerMove:(e:React.PointerEvent<HTMLButtonElement>)=>{const g=moduleDrag.current;if(!g||g.pid!==e.pointerId)return;if(!g.moved&&Math.hypot(e.clientX-g.sx,e.clientY-g.sy)<6)return;if(!g.moved){g.moved=true;setPendingCable(null);setAutoCable(undefined);setHeldOptic(kind);setOpticDragging(true);}
   const r=mapStage.current?.getBoundingClientRect();if(r&&opticGhost.current){opticGhost.current.style.left=`${e.clientX-r.left}px`;opticGhost.current.style.top=`${e.clientY-r.top}px`;}const t=portUnder(e.clientX,e.clientY),k=t?`${t.device}:${t.port}`:'';if(k!==optTarget)setOptTarget(k);},
  onPointerUp:(e:React.PointerEvent<HTMLButtonElement>)=>{const g=moduleDrag.current;moduleDrag.current=null;if(!g||g.pid!==e.pointerId)return;if(!g.moved){arm();return;}setOpticDragging(false);setHeldOptic(null);setOptTarget('');
   const t=portUnder(e.clientX,e.clientY),id=t?.device??document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-device]')?.getAttribute('data-device');if(id)seatHeld(kind,id,t?.port);else note('Module put back in the tray.');},
  onPointerCancel:()=>{moduleDrag.current=null;setOpticDragging(false);setHeldOptic(null);setOptTarget('');},
  onKeyDown:(e:React.KeyboardEvent<HTMLButtonElement>)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();arm();}},
 };}
 /** `auto` = the learner asked for the app to choose (Automatic cable, Quick link), whatever the fitting mode. */
 function connect(a:Endpoint,b:Endpoint,preferred?:CableType,auto=false):Endpoint|undefined{
  if(board.cables.length>=4000){note('This workspace supports at most 4000 cables.');return;}
  if(!auto&&getFitMode()==='manual'){const cages=[a,b].filter(e=>{const d=at(board,e.device);return d&&cageOf(d,e.port);});
   if(cages.length){const open=cages.find(e=>seatedModule(at(board,e.device)!,e.port)==='empty');
    for(const ct of preferred?[preferred]:CABLE_TYPE_KEYS as CableType[]){const r=manualPlug(board,a,b,ct);if(!r.board||r.need||open&&!preferred)continue;update(r.board,`Connected ${endpointLabel(board,a)} ↔ ${endpointLabel(board,b)} with ${CABLE_TYPES[ct].label}.`);const pref=at(board,b.device)?.kind==='switch'?b:a;select(pref.device);setConfigPort(pref.port);return pref;}
    const need=preferred?manualPlug(board,a,b,preferred).need:undefined,end=need?.end??open;
    if(end){openPicker({end,...(preferred?{type:preferred}:{}),peer:sameEndpoint(end,a)?b:a});return;}
    note(cableTypeProblem(board,a,b,preferred??'om4-lc-lc')||'The two modules do not match. Click a port and choose Module options to change one.');return;}}
  const fits=cableTypesForPair(board,a,b),t=preferred&&fits.includes(preferred)?preferred:fits[0];
  if(!t){
   // Automatic: like a tech with a full tray — try each cable type and seat the optics/DAC plugs it needs at both ends.
   const da=at(board,a.device),db=at(board,b.device),sameRack=Boolean(da?.rack&&da.rack===db?.rack);
   const order=[...CABLE_TYPE_KEYS].sort((p,q)=>{const s=(k:string)=>/dac/.test(k)?(sameRack?0:3):/aoc/.test(k)?2:/om4|os2|mpo/.test(k)?(sameRack?2:1):0;return s(p)-s(q);});
   let copperSfp=false;
   for(const ct of order){const r=plugCable(board,a,b,ct as CableType);if(r.board&&r.seated.some(s=>/\bT1G\b|\bT10G\b|1000BASE-T|10GBASE-T/.test(String(s)))){copperSfp=true;continue;}if(r.board){const pref=at(board,b.device)?.kind==='switch'?b:a;update(r.board,`Connected ${endpointLabel(board,a)} ↔ ${endpointLabel(board,b)} with ${CABLE_TYPES[ct as CableType].label}${r.seated.length?` · seated ${r.seated.join(', ')}`:''}.`);select(pref.device);setConfigPort(pref.port);return pref;}}
   note(cableTypeProblem(board,a,b,portMedium(at(board,a.device)!,a.port)==='fiber'&&portMedium(at(board,b.device)!,b.port)==='fiber'?'om4-lc-lc':'cat6-ethernet')+(copperSfp?' Tip: an RJ-45 cable fits this SFP cage only with a copper SFP module (1000BASE-T / 10GBASE-T) — seat one in the port card first, then cable it.':''));return;}
  const spec=CABLE_TYPES[t];
  // A named cable seats the transceivers it needs at both ends (cages are empty until a module is seated), like plug mode.
  const pc=plugCable(board,a,b,t),next=pc.board??{...board,cables:[...board.cables,{id:key(),a,b,media:spec.media,type:t} as Cable]};
  const pref=at(board,b.device)?.kind==='switch'?b:a;
  const practice=nextPracticeLink(next);
  update(next,`Connected ${endpointLabel(board,a)} ↔ ${endpointLabel(board,b)} with ${spec.label}.${practice?' Next: '+practice.purpose:at(board,pref.device)?.kind==='switch'?' Click a port to configure it.':''}`);
  select(pref.device);setConfigPort(pref.port);
  return pref;
 }
 function wire(){
  if(!connect(wireStart,wireEnd,cableType))return;
  setWireStart(noEnd());setWireEnd(noEnd());
 }
 function cablePortClick(e:Endpoint){
  const pc=pendingCable;if(!pc)return;
  const label=CABLE_TYPES[pc.type].label;
  if(!pc.from){const acc=acceptsCable(board,e,pc.type);if(!acc.ok){note(acc.reason);return;}if(needsModule(e,pc.type))return;setPendingCable({...pc,from:e});note(`${label} plugged into ${endpointLabel(board,e)}${seatsText(acc.optic)}. Now click the far-end port.`);return;}
  if(sameEndpoint(pc.from,e)){setPendingCable({...pc,from:null});setCablePt(null);note('Unplugged that end. Choose the first port again.');return;}
  const res:ReturnType<typeof manualPlug>=getFitMode()==='manual'?manualPlug(board,pc.from,e,pc.type):plugCable(board,pc.from,e,pc.type);
  if(res.need){openPicker({end:res.need.end,type:pc.type,peer:sameEndpoint(res.need.end,e)?pc.from:e});note(res.reason);return;}
  if(!res.board){note(res.reason);return;}
  const pref=at(board,e.device)?.kind==='switch'?e:pc.from;
  const connected=pc.original?reconnectCarriedCable(board,res.board,pc.original,pc.from):res.board;
  update(connected,`Connected ${endpointLabel(board,pc.from)} ↔ ${endpointLabel(board,e)} with ${label}.${res.seated.length?` Seated ${res.seated.join(' and ')}.`:''}`);
  setPendingCable(null);setCablePt(null);clearMagSnap();select(pref.device);if(servicePort(at(board,pref.device),pref.port)){setFocus({kind:'device',id:pref.device});setInspTab('physical');}else{setConfigPort(pref.port);setFocus({kind:'port',...pref});}setLiveOpen(false);
 }
 function portTap(e:Endpoint){
  if(heldOptic){seatHeld(heldOptic,e.device,e.port);return;}
  if(!connecting&&!pendingCable&&autoCable===undefined&&toolTap(e.device))return;
  if(autoCable!==undefined){
   if(!autoCable){if(cableAt(board,e)){note(`${endpointLabel(board,e)} already has a cable.`);return;}setAutoCable(e);note(`Automatic: from ${endpointLabel(board,e)}. Click the far-end port — the right cable and optics are chosen for you.`);return;}
   if(sameEndpoint(autoCable,e)){setAutoCable(null);note('Cleared. Click the first port again.');return;}
   if(e.device===autoCable.device){note('Choose a port on a different device.');return;}
   if(cableAt(board,e)){note(`${endpointLabel(board,e)} already has a cable.`);return;}
   connect(autoCable,e,undefined,true);setAutoCable(null);return;
  }
  if(pendingCable){cablePortClick(e);return;}
  if(connecting){selectConnectPort(e.device,e.port);return;}
  inspectPort(e);
 }
 /** 3D port click: plug the held cable (with the engine's refusal reason shown over 3D), else inspect the port. */
 function scenePort(e:Endpoint){
  if(heldOptic){seatHeld(heldOptic,e.device,e.port);return;}
  if(replug&&pinCable){const r=replugCable(pinCable.id,replug,e);setCableMsg(r.reason);setWhy3d(r.board?'':r.reason);if(r.board){if(r.board!==board)update(r.board,r.reason);setReplug(null);}return;}
  if(pendingCable){const pc=pendingCable;let why='';if(!pc.from){const acc=acceptsCable(board,e,pc.type);if(!acc.ok)why=acc.reason;}else if(!sameEndpoint(pc.from,e)){const r=plugCable(board,pc.from,e,pc.type);if(!r.board)why=r.reason;}setWhy3d(why);cablePortClick(e);return;}
  const dv=at(board,e.device),socket=servicePort(dv,e.port);if(dv&&socket){
   const cord=serviceCables(board).find(c=>sameEndpoint(c.a,e)||sameEndpoint(c.b,e));
   if(cord){setPinCable({id:cord.id});setCableMsg('');setReplug(null);setWhy3d('');return;}
   const types=serviceTypesFor(dv,e.port),type=types.find(t=>serviceTargets(board,t,e).length>0)??types[0];
   if(type){setAutoCable(undefined);setPendingCable({type,from:e});setWhy3d('');note(`${CABLE_TYPES[type].label} plugged into ${dv.name} ${socket.label}. Click a compatible far-end socket.`);}return;
  }
  inspectPort(e);
 }
 function bulkSelect(devId:string,w:'free'|'copper'|'fiber'|'all'){const dv=at(board,devId);if(!dv)return;const ps=ports(dv).filter(p=>w==='all'||(w==='free'?!cableAt(board,{device:devId,port:p}):w==='copper'?portMedium(dv,p)==='copper':portMedium(dv,p)!=='copper'));if(ps.length<2){note('Fewer than two ports match.');return;}select(devId);setPortSel(ps);setFocus({kind:'port',device:devId,port:ps[0]});note(`${ps.length} ports selected — configure them together in the inspector.`);}
 /** Copy the shared baseline (VLAN names, management services, users, VTY, DNS, NTP/syslog/SNMP) — never addresses or hostname. */
 function copySettings(fromId:string,toId:string){const a=at(board,fromId),b=at(board,toId);if(!a?.net||!b)return;const n=a.net,keep={vlans:n.vlans,services:n.services,users:n.users,vty:n.vty,domain:n.domain,nameServers:n.nameServers,rsaKeyBits:n.rsaKeyBits,clock:n.clock,stp:n.stp,enablePassword:n.enablePassword,lines:n.lines,features:n.features};
  const clean=Object.fromEntries(Object.entries(keep).filter(([,v])=>v!==undefined));update({...board,devices:board.devices.map(x=>x.id===toId?{...x,net:{...x.net,...clean}}:x)},`Copied ${Object.keys(clean).length} settings (${Object.keys(clean).join(', ')}) from ${a.name} to ${b.name}. Addresses and hostname were not copied.`);}
 function inspectPort(e:Endpoint){
  if(shiftRef.current&&focus?.kind==='port'&&focus.device===e.device){shiftRef.current=false;const base=portSel.length?portSel:[focus.port];const next=base.includes(e.port)?base.filter(p=>p!==e.port):[...base,e.port];setPortSel(next);if(next.length)setFocus({kind:'port',device:e.device,port:next[next.length-1]});note(`${next.length} port${next.length===1?'':'s'} selected — configure them together in the inspector.`);return;}
  shiftRef.current=false;setPortSel([]);
  select(e.device);setConfigPort(e.port);setFocus({kind:'port',...e});setLiveOpen(false);setMulti([]);setSelCables([]);dismissHoverNow();
  // Clicking a cabled port traces its whole physical run (through patch panels); a free port clears the trace.
  setTraceId(cableAt(board,e)?.id??'');setTraceFull(true);
 }
 function dropPalette(clientX:number,clientY:number,item:LibraryItem){
  const k=item.kind;
  if(diagramShownRef.current){const svg=mapStage.current?.querySelector<SVGSVGElement>('svg.diagram-svg')??null,r=svg?.getBoundingClientRect(),hit=document.elementFromPoint(clientX,clientY);
   if(!r||clientX<r.left||clientX>r.right||clientY<r.top||clientY>r.bottom||!hit?.closest('svg.diagram-svg')){note('Drop equipment on the open diagram canvas to place it.');return;}
   const pos=diagramClientPoint(svg,clientX,clientY);if(pos)addDevice(k,undefined,item.model,pos);return;}
  const svg=diagram.current;if(!svg)return addDevice(k,undefined,item.model);
  const r=svg.getBoundingClientRect();
  if(clientX<r.left||clientX>r.right||clientY<r.top||clientY>r.bottom){note('Drop equipment on the map to place it.');return;}
  const pt=svg.createSVGPoint();pt.x=clientX;pt.y=clientY;const m=svg.getScreenCTM();
  const at2=m?pt.matrixTransform(m.inverse()):pt;const id=addDevice(k,{x:at2.x,y:at2.y},item.model);if(id)setSettle(id);
 }
 /** Client (screen) point → diagram user units, for live drop validation while dragging from the palette. */
 function clientToSvg(clientX:number,clientY:number):{x:number;y:number}|null{const svg=diagram.current,m=svg?.getScreenCTM();if(!svg||!m)return null;const pt=svg.createSVGPoint();pt.x=clientX;pt.y=clientY;const q=pt.matrixTransform(m.inverse());return {x:q.x,y:q.y};}
 function selectConnectPort(id:string,port:string){
  const e={device:id,port};
  if(!connecting){openPort(e);return;}
  const existing=cableAt(board,e);
  if(existing){note(`${endpointLabel(board,e)} is already connected. Choose a free port, or close Connect and click the port to change it.`);return;}
  if(!wireStart.port||wireStart.device===id){setWireStart(e);setWireEnd(noEnd());}
  else setWireEnd(e);
 }
 function selectOnCanvas(id:string){
  if(!connecting&&toolTap(id))return;
  if(!connecting){setSelCables([]);select(id);armCli(id);return;}
  if(!wireStart.port||wireStart.device===id){if(wireStart.device!==id)setWireStart({device:id,port:''});}
  else if(wireEnd.device!==id)setWireEnd({device:id,port:''});
 }
 /** A loaded lab / planner build / imported file / level is its designed, saved state: startup = running on every
  configurable device, so the unsaved chip starts at 0 and only the learner's own edits count. */
 function asSaved(b:Board):Board{let changed=false;const devices=b.devices.map(d=>{if(d.kind==='patch'||isHost(d)||noNetCfg(d))return d;let n=0;try{n=unsavedCount(d);}catch{return d;}if(!n)return d;
   try{const cfg=currentConfig(d);changed=true;return {...d,net:saveStartup(d,{startup:cfg})};}catch{return d;}});return changed?{...b,devices}:b;}
 /** Opening a saved project keeps an open day-one lesson's tasks on screen (Dec 18 feedback): the same board keeps its
     ticks, a different board re-derives them from the new work. Build/career guides are board-specific and still close. */
 function keepLessonOnOpen(nb:Board){const kept=howto;if(!kept||!kept.id.startsWith('day1-'))return;
  if(dayOneSessionOnProjectOpen(kept.id,readGuideSession(kept.id).progress,nb)==='fresh'){clearGuideSession(kept.id);setHowto({...kept});}else setHowto(kept);}
 function replace(next0:Board,message:string,kind:SwitchKind='lab',keepUnsaved=false){dismissToolboxes(kind); /* task 0: a new board puts the old one's tools away first; a caller that opens its own panel afterwards (an exercise's traffic) still wins */const next=(keepUnsaved||(kind==='open'&&Boolean(howto?.keepUnsaved)))?next0:asSaved(next0);engine.resync(next);exportedBoard.current=next;stockLab.current=false; /* a just-loaded lab / file matches its source: nothing to export yet */setTeach(null); /* a teaching card about the old workspace never survives loading a new one */
  // a new board ends everything tied to the old one: its build guide (callers that bring a guide set it right after) and the career overlay
  setGuide(null);setHowto(null);setWalk(null);setMissionRef(null);guideAssist.current=undefined;if(careerOpen)setCareerOpen(false);
  setFocus(null);setMulti([]);setSelCables([]);setTucked(null);setMissionFolded(false);viewCams.current.clear();clearRecentWork();resetBoardSurfaceState();setBoardGen(boardGeneration());setCliQueue(null);
  setWorldArrival(null);setWorldPlace(null);setDcSitePick(undefined);siteFit.current=null;worldReturn.set(undefined);
  boardSwap.current=true;update(next,message,false,true);setUndoBoard(board.devices.length||board.racks.length?board:null);undoAfter.current=next;undoKind.current='replace';
  setPick('');setConfigPort('');setChassisOpen(false);setLiveOpen(false);dismissHoverNow();clearLive();setCam2d({x:0,y:0,zoom:1});setPlacement('');setStackTarget('');setFile(null);setFileMessage('');setWireStart(noEnd());setWireEnd(noEnd());setTraceFrom('');setTraceTo('');setChosenCable('');
  if(kind==='open')keepLessonOnOpen(next); // every project open (dialog, recent, file, import) keeps the lesson tasks
 }
 function trace(){
  if(traceMode==='l3'){trace3();return;}
  const r=path(board,traceFrom,traceTo);setHighlight(r.links);setHops(r.hops);setTraceMessage(r.message);note(r.message);
 }
 /** Layer 3 check for routed labs: a real traceroute from the source device (each routed hop answers with TTL exceeded),
     with the L3 hops named and the links between consecutive hops lit on the map. */
 function trace3(){
  const src=at(board,traceFrom),dst=at(board,traceTo);if(!src||!dst)return;
  let r:ReturnType<typeof rt.traceroute>;try{r=rt.traceroute(board,traceFrom,traceTo);}catch(e){const m=`Traceroute failed: ${(e as Error).message}`;setTraceMessage(m);note(m);return;}
  const owner=(ip?:string)=>ip?deviceByIp(board,ip):undefined;
  const hopsOut=(r.hops??[]).map(h=>{const d=owner(h.from),ok=h.rtts.some(x=>x!==null);
   return {cable:`ttl${h.ttl}`,ok,frame:`Hop ${h.ttl}`,from:ok?`${d?.name??h.from}`:'* * *',to:h.from??'no answer',detail:ok?`${h.rtts.filter((x):x is number=>x!==null).map(x=>`${Math.max(1,Math.round(x))} ms`).join(' ')}${d&&d.id===dst.id?' · destination':''}`:'no reply within the timeout (a filter, a missing route back, or a device that does not send TTL exceeded)'};});
  const chain=[src.id,...(r.hops??[]).map(h=>owner(h.from)?.id).filter((x):x is string=>!!x)];
  const lit=board.cables.filter(c=>chain.some((x,i)=>i>0&&((c.a.device===chain[i-1]&&c.b.device===x)||(c.b.device===chain[i-1]&&c.a.device===x)))).map(c=>c.id);
  const reached=(r.hops??[]).some(h=>owner(h.from)?.id===dst.id);
  const msg=reached?`${dst.name} answered after ${(r.hops??[]).length} routed hop${(r.hops??[]).length===1?'':'s'} from ${src.name}.`:`${dst.name} did not answer the traceroute from ${src.name}: the last hop that answered is where to look next.`;
  setHighlight(lit);setHops(hopsOut as typeof hops);setTraceMessage(msg);note(msg);
 }
 function runAction(a:GuideAction){
  const dv='device' in a?at(board,a.device):undefined;
  switch(a.kind){
   case 'profile':if(dv)patch(dv.id,{portProfiles:{...dv.portProfiles,[a.port]:a.profile}},`${dv.name} ${realPortName(dv,a.port)}: ${a.profile.mode==='access'?`access VLAN ${a.profile.vlan}`:`trunk allows ${a.profile.allowed.join(', ')}`}.`);break;
   case 'power':if(dv)patch(dv.id,{power:true},`${dv.name} powered on.`);break;
   case 'psu':if(dv)patch(dv.id,{psus:[true,true]},`${dv.name}: both PSUs seated.`);break;
   case 'enable':if(dv)patch(dv.id,{disabled:dv.disabled.filter(x=>x!==a.port)},`${dv.name} ${realPortName(dv,a.port)} ${portAdminPhrase(dv,a.port,true)}.`);break;
   case 'optic':if(dv)patch(dv.id,{optics:{...dv.optics,[a.port]:a.optic}},`${dv.name} ${realPortName(dv,a.port)}: seated ${a.optic}.`);break;
   case 'focus':if(dv){if(a.port)inspectPort({device:dv.id,port:a.port});else{select(dv.id);setFocus({kind:'device',id:dv.id});setLiveOpen(false);}}break;
   case 'cable':setPendingCable({type:a.type,from:null});setCablePt(null);if(a.from){const acc=acceptsCable(board,a.from,a.type);if(acc.ok&&needsModule(a.from,a.type))break;if(acc.ok){setPendingCable({type:a.type,from:a.from});note(`${CABLE_TYPES[a.type].label} plugged into ${endpointLabel(board,a.from)}. Click the far-end port.`);}else note(acc.reason);}else note(`Holding ${CABLE_TYPES[a.type].label}. Click a highlighted port.`);break;
   case 'verify':{const r=path(board,a.from,a.to);setTraceFrom(a.from);setTraceTo(a.to);setHighlight(r.links);setHops(r.hops);setTraceMessage(r.message);note(r.message);break;}
   case 'tidy':tidyLayout();break;
  }
 }
 function runCommands(c:GuideCommands){
  const dv=at(board,c.device);if(!dv)return;
  select(dv.id);if(cliBottom&&cliKindOf(dv)==='cli'){setLiveOpen(false);showCli(dv.id);}else{setFocus(f=>f&&('id' in f?f.id:f.device)===dv.id?f:{kind:'device',id:dv.id});setLiveOpen(true);}setCliQueue({id:Date.now(),deviceId:dv.id,lines:c.lines});
 }
 /** Find a compatible, free 2D port tightly under `svgPt` (almost covering the port opening, with neighbor-pitch clamp and pull-out hysteresis). */
 function magneticTarget(svgPt:{x:number;y:number},type?:CableType,from?:Endpoint|null,b:Board=board):MagneticPortCandidate|null{
  const cands:MagneticPortCandidate[]=[];
  const copperHeld=Boolean(type&&cableMech(type).medium==='copper');
  const faceFor=(x:Device)=>view==='dc'&&!x.zeroU?(dcSide==='rear'?'rear':'front'):undefined;
  for(const dv of b.devices){
   if(from&&from.device===dv.id)continue;
   if(view==='dc'&&dcSide==='rear'&&!dv.zeroU&&Boolean(dv.rack))continue; // rear of racked devices renders no data ports
   const face=faceFor(dv);
   for(const p of ports(dv)){
    const e={device:dv.id,port:p};
    if(cableAt(b,e))continue;
    if(copperHeld&&!(portMedium(dv,p)==='copper'||/^T(1|10)G$/.test(String(portOptic(dv,p)))))continue; // match dimmed SFP cages
    const fits=type?acceptsCable(b,e,type).ok:from?cableTypesForPair(b,from,e).length>0:true;
    if(!fits)continue;
    const j=faceJack(dv,p,face);if(!j)continue;
    const [cx,cy]=portCoords(dv,p);
    cands.push({endpoint:e,cx,cy,w:j.w,h:j.h});
   }
  }
  const hit=findMagneticPort(svgPt,cands,magSnapRef.current?.endpoint);
  const prev=magSnapRef.current;
  if(hit?.endpoint.device!==prev?.endpoint.device||hit?.endpoint.port!==prev?.endpoint.port){
   magSnapRef.current=hit;setMagSnap(hit);
  }
  return hit;
 }
 function dropCable(clientX:number,clientY:number,type:CableType){
  if(diagramShownRef.current){clearMagSnap();setCablePt(null);const hit=document.elementFromPoint(clientX,clientY),pill=hit?.closest('svg.diagram-svg [data-pill]')?.getAttribute('data-pill'),id=hit?.closest('svg.diagram-svg [data-dev]')?.getAttribute('data-dev');
   if(pill){const i=pill.lastIndexOf(':'),e={device:pill.slice(0,i),port:pill.slice(i+1)},a=acceptsCable(board,e,type);if(a.ok&&needsModule(e,type)){setPendingCable({type,from:null});return;}if(a.ok){setPendingCable({type,from:e});note(`Connected first end to ${endpointLabel(board,e)}. Choose the far-end port.`);}else{setPendingCable(null);note(a.reason);}return;}
   if(id&&at(board,id)){setPendingCable({type,from:null});setDiagramPortDevice(id);return;}
   cancelHeldCable('Drop the cable on a diagram device or port.');return;}
  const snapped=magSnapRef.current;
  clearMagSnap();
  if(snapped){
   const e=snapped.endpoint,acc=acceptsCable(board,e,type);
   if(acc.ok&&needsModule(e,type)){setPendingCable({type,from:null});return;}
   if(acc.ok){
    setPendingCable({type,from:e});setCablePt({x:snapped.cx,y:snapped.cy});
    note(`${CABLE_TYPES[type].label} plugged into ${endpointLabel(board,e)}${seatsText(acc.optic)}. Now move to the far-end port or device (Esc or empty space cancels).`);
    return;
   }
  }
  const hit=document.elementFromPoint(clientX,clientY);
  const id=hit?.closest('[data-port]')?.getAttribute('data-port');
  if(id){
   const i=id.lastIndexOf(':'),e={device:id.slice(0,i),port:id.slice(i+1)},acc=acceptsCable(board,e,type);
   if(!acc.ok){setPendingCable(null);setCablePt(null);note(acc.reason);setPortFlash({e,why:acc.reason,n:Date.now()});return;}
   if(needsModule(e,type)){setPendingCable({type,from:null});return;}
   const dv=at(board,e.device);const q=dv?portCoords(dv,e.port):null;
   setPendingCable({type,from:e});if(q)setCablePt({x:q[0],y:q[1]});note(`${CABLE_TYPES[type].label} plugged into ${endpointLabel(board,e)}${seatsText(acc.optic)}. Now click the far-end port or device (Esc or empty space cancels).`);
   return;
  }
  const devId=hit?.closest('[data-device]')?.getAttribute('data-device');
  if(devId){
   const p=pickDropPortForCable(board,devId,type);
   if(!p){setPendingCable(null);setCablePt(null);note(`${at(board,devId)?.name??'That device'} has no free compatible port for ${CABLE_TYPES[type].label}.`);return;}
   const e={device:devId,port:p},acc=acceptsCable(board,e,type);
   if(needsModule(e,type)){setPendingCable({type,from:null});return;}
   const dv=at(board,devId);const q=dv?portCoords(dv,p):null;
   setPendingCable({type,from:e});if(q)setCablePt({x:q[0],y:q[1]});note(`${CABLE_TYPES[type].label} plugged into ${endpointLabel(board,e)}${seatsText(acc.optic)}. Now click the far-end port or device (Esc or empty space cancels).`);
   return;
  }
  // Dropped on empty canvas: put the cable cleanly back so it never gets stuck on the mouse
  setPendingCable(null);setCablePt(null);setCableGhost(null);
  note(`Drop ${CABLE_TYPES[type].label} onto a device or port — or click it in the tray, then click two ports.`);
 }
 function exportBoard(){
  exportedBoard.current=board;
  const entry=saveRecentProject(projectName,board,{id:projectId,notes:projectNotes,level});
  setProjectId(entry.id);setProjectName(entry.name);setProjectNotes(entry.notes??'');
  void downloadProjectFile(entry.name,board,{level,notes:entry.notes}).then(res=>{if(res!=='cancelled')note(`Saved “${entry.name}” to file (.atlas.json) and Recent Projects.`);});
 }

 const dcPos=new Map<string,[number,number]>();
 let stagingBottom=RACK_TOP+220;
 if(view==='dc'){
  let sy=RACK_TOP+24;
  const sx=rackX(board.racks.length)+RACK_W/2+(board.racks.length?20:RACK_W+150);
  for(const dev of board.devices){
   const s=panelSpec(dev),i=board.racks.findIndex(r=>r.id===dev.rack);
   if(i>=0&&dev.zeroU){const r=board.racks[i];dcPos.set(dev.id,[zeroUX(r,i,dev.zeroU.side,dev),RACK_TOP+r.units*uhOf(r)/2]);}
   else if(i>=0&&deviceUnits(dev)){const r=board.racks[i],u=deviceUnits(dev);dcPos.set(dev.id,[rackX(i)+RACK_W/2,RACK_TOP+(r.units-(dev.unit+u-1))*uhOf(r)+u*uhOf(r)/2]);}
   else{dcPos.set(dev.id,[sx,sy+s.h/2]);sy+=s.h+52;}
  }
  stagingBottom=Math.max(stagingBottom,sy);
 }
 const stagingX=rackX(board.racks.length)+(board.racks.length?20:RACK_W+150);
 const tierMap=useMemo(()=>new Map(board.devices.map(d=>[d.id,{self:d,t:stackTier(board,d)}])),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [board.devices]);
 const tierOf=(d:Device)=>tierMap.get(d.id)?.self===d?tierMap.get(d.id)!.t:stackTier(board,d);
 const nodeCoords=(dev:Device):[number,number]=>{
  if(dcDrag?.id===dev.id)return [dcDrag.x,dcDrag.y];
  if(view==='dc')return dcPos.get(dev.id)??[dev.x,dev.y];
  const t=(tierMap.get(dev.id)?.self===dev?tierMap.get(dev.id)!.t:undefined)??stackTier(board,dev);  /* v32: O(1) per device instead of a board scan */
  return [t.root.x+t.index*12,t.root.y-t.index*(panelSpec(dev).h+22)];
 };
 /** Width (+ gap) of a 0U strip drawn on the visual right of this rack, so in-rack labels start beyond it. */
 const rightStripW=(rackId:string)=>{if(view!=='dc')return 0;const i=board.racks.findIndex(r=>r.id===rackId),r=board.racks[i];if(!r)return 0;const z=board.devices.find(d=>d.rack===rackId&&d.zeroU&&(dcSide==='rear'?d.zeroU.side==='right':d.zeroU.side==='left'));return z?panelSpec(z).w*zeroUScale2(r,z)[0]+12:0;};
 const devScale2=(dev:Device):[number,number]=>{if(!dev.zeroU)return [1,1];if(view!=='dc')return [.8,.22]; /* network map: 0U strips drawn as short stubs (their outlets stay addressable) so they don't frame the topology */const r=board.racks.find(q=>q.id===dev.rack);return r?zeroUScale2(r,dev):[1,1];};
 const portCoords=(dev:Device,port:string):[number,number]=>{
  const [x,y]=nodeCoords(dev),[dx,dy]=faceplatePort(dev,port),[kx,ky]=devScale2(dev);return [x+dx*kx,y+dy*ky];
 };
 /** Rack-elevation side label: shrink to the gap before the next rack (the last rack has open space), but never below
     9 px on screen — when the full name cannot fit at that size, the short hostname (before the first dot) is shown. */
 const sideLabel=(x:Device,base:number):{fs:number;text:string;inside?:boolean}=>{
  const inR=view==='dc'&&Boolean(x.rack),ri=board.racks.findIndex(r=>r.id===x.rack),slot=rackSlot[ri]??ri,ni=rackSlot.findIndex(v=>v===slot+1),last=ni<0;
  if(!inR)return {fs:base,text:x.name};
  // open space right of the last rack (or a single rack): grow to 9 px on screen when the zoomed-out cap would be smaller
  if(last||board.racks.length<2)return {fs:Math.max(base,Math.min(9/Math.max(kScale,.05),80)),text:x.name};
  // v37 DC-1: the real gap — from where the label starts (past this rack's rail and 0U strip) to the next cabinet's edge and its own left 0U strip
  const r0=board.racks[ri],nr=board.racks[ni],nLeft=board.devices.find(d=>d.rack===nr.id&&d.zeroU&&(dcSide==='rear'?d.zeroU.side==='left':d.zeroU.side==='right'));
  const startX=rackX0(r0,ri)+RAIL*2+fwOf(r0)+10+rightStripW(r0.id)+(kq>1.5?20*1.5/kq:kq<.95?Math.min(54,20/kq):20),endX=rackX0(nr,ni)-8-(nLeft?panelSpec(nLeft).w*zeroUScale2(nr,nLeft)[0]+6:0);
  // no usable gap (wide cabinets close together): the name sits on the device's own face instead of under the neighbour
  if(endX-startX<Math.max(60,(9/Math.max(kScale,.05))*.6*8)){const h=panelSpec(x).h;return {fs:Math.max(5,Math.min(base,h*.42,(fwOf(r0)*.55)/Math.max(6,x.name.length*.6))),text:x.name,inside:true};}
  const room=Math.min(RACK_GAP-40,endX-startX-6),minFs=9/Math.max(kScale,.05),fit=(t:string)=>Math.min(base,room/Math.max(6,(t.length+2)*.6));
  const full=fit(x.name);if(full>=minFs||full>=base)return {fs:full,text:x.name};
  const short=x.name.split('.')[0];return {fs:Math.max(fit(short),Math.min(base,minFs)),text:short};};
 /* v48 QA P1-1: routing ~1500 power/console cords costs ~0.7 s on a 2000-device world and ran on EVERY render (a shutdown
    re-routed every cord). Each cord's drawing is cached on what its route depends on: the view / rack side, its two ends'
    positions and panels, and the layout of the whole map (positions of every device) */
 const svcLayoutSig=useMemo(()=>{let h=0;for(const d of board.devices){const k=`${d.id}${Math.round(d.x)},${Math.round(d.y)}${d.rack??''}${d.stackOn??''}${d.name}${(d as {modelKey?:string}).modelKey??d.kind}`;for(let i=0;i<k.length;i++)h=(h*31+k.charCodeAt(i))|0;}return `${board.devices.length}:${h}`;},[board.devices]);
 /** the cable list's shape (ids + ends + type): an edit that re-creates the array with the same cables keeps every route */
 const cableSig=useMemo(()=>{let h=0;for(const c of board.cables){const k=`${c.id}${c.a.device}${c.a.port}${c.b.device}${c.b.port}${c.type??''}`;for(let i=0;i<k.length;i++)h=(h*31+k.charCodeAt(i))|0;}return `${board.cables.length}:${h}`;},[board.cables]);
 const svcCache=useRef(new Map<string,{key:string;el:React.ReactElement}>());
 const svcCords=()=>serviceCables(board).map(c=>{const da0=at(board,c.a.device),db0=at(board,c.b.device);if(!da0||!db0)return null;
        const pa=panelSpec(da0),pb=panelSpec(db0),ck=`${view}|${dcSide}|${svcLayoutSig}|${c.a.device}:${c.a.port}|${c.b.device}:${c.b.port}|${c.type}|${pa.w}x${pa.h}:${pb.w}x${pb.h}|${da0.name}|${db0.name}`;
        const hit=svcCache.current.get(c.id);if(hit&&hit.key===ck)return hit.el;const el=svcCord(c,da0,db0);svcCache.current.set(c.id,{key:ck,el});return el;});
 const svcCord=(c:ReturnType<typeof serviceCables>[number],da:Device,db:Device)=>{{
        // A service port on the face not being drawn (rear PSU inlets in a front view) is behind the chassis: the cord
        // leaves from behind the device's lower edge (x mirrored, as seen through the chassis), drawn dashed there.
        const face=(d:Device)=>view==='dc'&&!d.zeroU?(dcSide==='rear'?'rear':'front'):panelFace(panelSpec(d)); // racked and staging-bench gear flip with the rack side; 0U PDUs keep their outlet face
        const anchor=(d:Device,port:string):[number,number,boolean]=>{const sp=servicePort(d,port);if(!sp||sp.face===face(d)){const [x,y]=portCoords(d,port);return [x,y,false];}
         const [nx,ny]=nodeCoords(d),[kx,ky]=devScale2(d),ps=panelSpec(d);return [nx-sp.x*kx,ny+(ps.h/2+1.5)*ky,true];};
        const [x1,y1,h1]=anchor(da,c.a.port),[x2,y2,h2]=anchor(db,c.b.port),sag=Math.max(y1,y2)+16+Math.abs(x2-x1)*.08;
        // 0U PDU cords: out of the inlet to the side channel, along the channel, into the outlet (no loops across the rack face)
        const zr=view==='dc'&&(da.zeroU||db.zeroU)?(()=>{const [px,py,qx,qy]=da.zeroU?[x2,y2,x1,y1]:[x1,y1,x2,y2],lane=qx+(qx<px?9:-9);return `M${px} ${py} L${lane} ${py} L${lane} ${qy} L${qx} ${qy}`;})():null;
        const nr=view==='network'?svcRoute(c,da,db,x1,y1,x2,y2):null;
        return <g key={c.id} data-service-cable={c.id} data-a={c.a.device} data-b={c.b.device} className={`service-cable service-${c.media}`}><title>{`${CABLE_TYPES[c.type!]?.label??c.type}: ${da.name} ${servicePort(da,c.a.port)?.label??c.a.port} ↔ ${db.name} ${servicePort(db,c.b.port)?.label??c.b.port}`}</title><path d={zr??nr??`M${x1} ${y1} C${x1} ${sag} ${x2} ${sag} ${x2} ${y2}`} fill="none" stroke={CABLE_STYLE[c.type!]?.color??'#64748b'} style={{['--kd' as string]:cableOnDark(CABLE_STYLE[c.type!]?.color??'#64748b')}} strokeWidth={c.media==='power'?(view==='network'?1.3:1.8):1.2} strokeDasharray={c.media==='console'?'3 2':c.media==='power'&&view==='network'?'5 3':undefined} strokeLinecap="round" opacity={c.media==='power'&&view==='network'?.45:.9}/>{[[x1,y1,h1],[x2,y2,h2]].map(([px,py,h],k)=>h?<g key={k} className="cord-behind"><path d={`M${px} ${(py as number)-9} L${px} ${py}`} stroke={CABLE_STYLE[c.type!]?.color??'#64748b'} strokeWidth={c.media==='power'?1.8:1.2} strokeDasharray="1.6 1.4" opacity={.6}/><title>Plugged into the rear (behind the chassis)</title></g>:null)}</g>;}};
 /** v32 2D cable router (network map). Cords leave every jack straight down (the way a front-panel cord hangs), drop
  into a shared channel in the open gap between the two devices' rows — or, for gear in the same row, a channel just
  below it — run along it and rise/drop into the far jack, with rounded bends. Cords sharing a channel are bundled on
  parallel lanes 5 units apart, ordered by position so they do not cross each other, and never cut through a chassis. */
 const routeBox=(d:Device,off?:{x:number;y:number})=>{const [cx,cy]=nodeCoords(d),ps=panelSpec(d),ox=off?.x??0,oy=off?.y??0;return {top:cy+oy-ps.h/2,bot:cy+oy+ps.h/2,cx:cx+ox};};
 const cableLanes=useMemo(()=>{
  const groups=new Map<string,{id:string;k:number}[]>();
  if(view!=='network')return new Map<string,{lane:number;n:number}>();
  for(const c of board.cables){const da=at(board,c.a.device),db=at(board,c.b.device);if(!da||!db)continue;const A=routeBox(da),B=routeBox(db);
   const [u,l]=A.top<=B.top?[A,B]:[B,A],key=l.top-u.bot>40?`g${Math.round(u.bot/40)}:${Math.round(l.top/40)}`:`r${Math.round(Math.max(A.bot,B.bot)/40)}`;
   const [pa]=portCoords(da,c.a.port),[pb]=portCoords(db,c.b.port);(groups.get(key)??groups.set(key,[]).get(key)!).push({id:c.id,k:(pa+pb)/2});}
  const out=new Map<string,{lane:number;n:number}>();for(const g of groups.values()){g.sort((a,b)=>a.k-b.k);g.forEach((m,i)=>out.set(m.id,{lane:i%14,n:Math.min(14,g.length)}));}
  return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[svcLayoutSig,cableSig,view]); // eslint-disable-line react-hooks/exhaustive-deps
 const routeObstacles=useMemo(()=>view!=='network'?[]:board.devices.map(d=>{const [cx,cy]=nodeCoords(d),ps=panelSpec(d);/* v37 HW-5: the name label (badge + text above the box) is part of the obstacle, so cords route around it */return {id:d.id,x0:cx-ps.w/2,x1:Math.max(cx+ps.w/2,cx-ps.w/2+24+d.name.length*6.6),y0:cy-ps.h/2-22,y1:cy+ps.h/2};}),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [svcLayoutSig,view]); /* v48 re-check: keyed on the map's geometry (positions, names, models), not on every device edit — a port shutdown no longer re-routes every cable */
 /** Nearest x to `x` whose vertical run from y0 to y1 clears every chassis (except the cord's own two devices). */
 /** Obstacles bucketed into 120-unit horizontal bands: a corridor query only scans the bands it crosses. */
 const obsBands=useMemo(()=>{const m=new Map<number,typeof routeObstacles>();for(const o of routeObstacles)for(let k=Math.floor(o.y0/120);k<=Math.floor(o.y1/120);k++)(m.get(k)??m.set(k,[]).get(k)!).push(o);return m;},[routeObstacles]);
 const obsIn=(ya:number,yb:number)=>{const lo=Math.min(ya,yb),hi=Math.max(ya,yb),seen=new Set<typeof routeObstacles[number]>();for(let k=Math.floor(lo/120);k<=Math.floor(hi/120);k++)for(const o of obsBands.get(k)??[])if(o.y1>lo&&o.y0<hi)seen.add(o);return [...seen];};
 const freeX=(x:number,y0:number,y1:number,skip:string[])=>{const obs=obsIn(y0,y1).filter(o=>!skip.includes(o.id));const clear=(v:number)=>!obs.some(o=>v>o.x0-8&&v<o.x1+8);if(clear(x))return x;
  const cands=obs.flatMap(o=>[o.x0-14,o.x1+14]).filter(clear).sort((p,q)=>Math.abs(p-x)-Math.abs(q-x));return cands[0]??x;};
 /** Lowest chassis bottom across [xa,xb] in the band y0..y1 (a same-row channel runs below it). */
 const floorUnder=(xa:number,xb:number,y0:number,y1:number,skip:string[])=>obsIn(y0,y1).filter(o=>!skip.includes(o.id)&&o.x1>Math.min(xa,xb)&&o.x0<Math.max(xa,xb)).reduce((m,o)=>Math.max(m,o.y1),y1);
 /** Orthogonal polyline → path with rounded bends (radius r, clamped to each leg). */
 const roundPath=(pts:[number,number][],r:number)=>{const q=pts.filter((p,i)=>i===0||p[0]!==pts[i-1][0]||p[1]!==pts[i-1][1]);let d=`M${q[0][0].toFixed(1)} ${q[0][1].toFixed(1)}`;
  for(let i=1;i<q.length-1;i++){const [x0,y0]=q[i-1],[x,y]=q[i],[x1,y1]=q[i+1],l1=Math.hypot(x-x0,y-y0),l2=Math.hypot(x1-x,y1-y),k=Math.max(0,Math.min(r,l1/2,l2/2));
   const ax=x-(x-x0)/(l1||1)*k,ay=y-(y-y0)/(l1||1)*k,bx=x+(x1-x)/(l2||1)*k,by=y+(y1-y)/(l2||1)*k;d+=` L${ax.toFixed(1)} ${ay.toFixed(1)} Q${x.toFixed(1)} ${y.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;}
  const e=q[q.length-1];return d+` L${e[0].toFixed(1)} ${e[1].toFixed(1)}`;};
 /** True chassis bodies (no label band) for clearance checks, bucketed like obsBands. */
 const bodyKeep=useRef<{id:string;x0:number;x1:number;y0:number;y1:number}[]>([]);
 const bodyObs=useMemo(()=>{const now=view!=='network'?[]:board.devices.map(d=>{const [cx,cy]=nodeCoords(d),ps=panelSpec(d);return {id:d.id,x0:cx-ps.w/2,x1:cx+ps.w/2,y0:cy-ps.h/2,y1:cy+ps.h/2};}),was=bodyKeep.current;
  /* the same list while no chassis moved or changed size (a fitted module can make one taller), so an edit that moves nothing keeps every route */
  if(was.length===now.length&&now.every((o,i)=>{const q=was[i];return q.id===o.id&&q.x0===o.x0&&q.x1===o.x1&&q.y0===o.y0&&q.y1===o.y1;}))return was;return bodyKeep.current=now;},
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [board.devices,view]);
 /** device → the devices stacked on it (asked for both ends of every cable) */
 const stackedOn=useMemo(()=>{const m=new Map<string,string[]>();for(const v of board.devices)if(v.stackOn)(m.get(v.stackOn)??m.set(v.stackOn,[]).get(v.stackOn)!).push(v.id);return m;},[board.devices]);
 /** the last search per cable: shutting a port redraws its color, not its way (832 searches on a 2000-device world) */
 const routeMemo=useRef(new Map<string,{sig:string;obs:unknown;best:[number,number][]|undefined}>()).current;
 const bodyBands=useMemo(()=>{const m=new Map<number,typeof bodyObs>();for(const o of bodyObs)for(let k=Math.floor(o.y0/120);k<=Math.floor(o.y1/120);k++)(m.get(k)??m.set(k,[]).get(k)!).push(o);return m;},[bodyObs]);
 const routePts=useRef(new Map<string,[number,number][]>()).current;
 /** Does the axis-aligned segment clear every chassis body (2-unit margin) except the listed ones? */
 const segClear=(x0:number,y0:number,x1:number,y1:number,skip:string[])=>{const lx=Math.min(x0,x1)-2,hx=Math.max(x0,x1)+2,ly=Math.min(y0,y1)-2,hy=Math.max(y0,y1)+2;
  for(let k=Math.floor(ly/120);k<=Math.floor(hy/120);k++)for(const o of bodyBands.get(k)??[]){if(skip.includes(o.id))continue;if(lx<o.x1&&hx>o.x0&&ly<o.y1&&hy>o.y0)return false;}return true;};
 const pathLen=(p:[number,number][])=>{let l=0;for(let i=1;i<p.length;i++)l+=Math.abs(p[i][0]-p[i-1][0])+Math.abs(p[i][1]-p[i-1][1]);return l+p.length*30;};
 const pathClear=(p:[number,number][],skipA:string[],skipB:string[])=>p.every((q,i)=>i===0||segClear(p[i-1][0],p[i-1][1],q[0],q[1],i===1?skipA:i===p.length-1?skipB:[]));
 /** Shortest clear orthogonal path between two jacks (see cableRoute). */
 function routeSearch(x1:number,y1:number,x2:number,y2:number,A:{top:number;bot:number},B:{top:number;bot:number},skipA:string[],skipB:string[],lo:number,lane:number):[number,number][]|undefined{
  const cands:[number,number][][]=[];
  // 1) shared channel
  const ys=new Set<number>();const lo2=Math.min(A.top,B.top)-60,hi2=Math.max(A.bot,B.bot)+60;
  ys.add((A.top<=B.top?(A.bot+B.top)/2:(B.bot+A.top)/2)+lo);ys.add(Math.max(A.bot,B.bot)+22+Math.abs(lo));ys.add(Math.min(A.top,B.top)-22-Math.abs(lo));
  for(let k=Math.floor(lo2/120);k<=Math.floor(hi2/120);k++)for(const o of bodyBands.get(k)??[]){ys.add(o.y1+7+lane*2.5);ys.add(o.y0-7-lane*2.5);}
  const yl=[...ys].sort((p,q)=>Math.abs(p-(y1+y2)/2)-Math.abs(q-(y1+y2)/2)).slice(0,40);
  for(const h of yl){const p:[number,number][]=[[x1,y1],[x1,h],[x2,h],[x2,y2]];if(pathClear(p,skipA,skipB)){cands.push(p);if(cands.length>=3)break;}}
  // 2) side lanes beside the column(s)
  if(!cands.length){const hA=[A.bot+7+lane*2.5,A.top-7-lane*2.5],hB=[B.bot+7+lane*2.5,B.top-7-lane*2.5];
   const xs=new Set<number>();const bandLo=Math.min(A.top,B.top)-10,bandHi=Math.max(A.bot,B.bot)+10;
   for(let k=Math.floor(bandLo/120);k<=Math.floor(bandHi/120);k++)for(const o of bodyBands.get(k)??[]){xs.add(o.x0-12-lane*4);xs.add(o.x1+12+lane*4);}
   const xl=[...xs].sort((p,q)=>Math.abs(p-(x1+x2)/2)-Math.abs(q-(x1+x2)/2)).slice(0,40);
   outer:for(const xc of xl)for(const ha of hA)for(const hb of hB){const p:[number,number][]=[[x1,y1],[x1,ha],[xc,ha],[xc,hb],[x2,hb],[x2,y2]];if(pathClear(p,skipA,skipB)){cands.push(p);if(cands.length>=4)break outer;}}}
  return cands.sort((p,q)=>pathLen(p)-pathLen(q))[0];
 }
 /** v32 orthogonal router: every chassis body (switches, sleds, 0U PDUs, power shelves, BBUs) is an obstacle.
  Tries, shortest first: a shared channel (down/up out of the jack, across, into the far jack), then a side-lane
  route (out of the jack into the gap above/below its own chassis, along that gap to a clear vertical lane beside
  the column, along the lane, and in through the gap at the far device). Bundled cords take parallel lanes. */
 function cableRoute(c:Cable,x1:number,y1:number,x2:number,y2:number,i:number,offA?:{x:number;y:number},offB?:{x:number;y:number}):string{
  const da=at(board,c.a.device),db=at(board,c.b.device);if(view!=='network'||!da||!db)return netRoute(x1,y1,x2,y2,i);
  const A=routeBox(da,offA),B=routeBox(db,offB),ln=cableLanes.get(c.id)??{lane:i%3,n:3},lo=(ln.lane-(ln.n-1)/2)*5,lane=ln.lane%8;
  const skipA=[da.id,...(da.stackOn?[da.stackOn]:[]),...(stackedOn.get(da.id)??[])],skipB=[db.id,...(db.stackOn?[db.stackOn]:[]),...(stackedOn.get(db.id)??[])];
  if(offA||offB){/* live drag: cheap shape, the full search runs on drop */const yc=(A.top<=B.top?(A.bot+B.top)/2:(B.bot+A.top)/2)+lo;return roundPath([[x1,y1],[x1,yc],[x2,yc],[x2,y2]],10);}
  const sig=[x1,y1,x2,y2,A.top,A.bot,B.top,B.bot,lo,lane,skipA,skipB].join(),memo=routeMemo.get(c.id);
  const best=memo&&memo.sig===sig&&memo.obs===bodyObs?memo.best:routeSearch(x1,y1,x2,y2,A,B,skipA,skipB,lo,lane);if(memo?.sig!==sig||memo.obs!==bodyObs)routeMemo.set(c.id,{sig,obs:bodyObs,best});

  if(!best){const legacy=legacyRoute(c,x1,y1,x2,y2,i);return legacy;}
  routePts.set(c.id,best);return roundPath(best,12);
 }
 function legacyRoute(c:Cable,x1:number,y1:number,x2:number,y2:number,i:number,offA?:{x:number;y:number},offB?:{x:number;y:number}):string{
  const da=at(board,c.a.device),db=at(board,c.b.device);if(view!=='network'||!da||!db)return netRoute(x1,y1,x2,y2,i);
  const A=routeBox(da,offA),B=routeBox(db,offB),ln=cableLanes.get(c.id)??{lane:i%3,n:3},lo=(ln.lane-(ln.n-1)/2)*5,skip=[da.id,db.id,...(da.stackOn?[da.stackOn]:[]),...(db.stackOn?[db.stackOn]:[])];
  const upperIsA=A.top<=B.top,[xu,yu,U,xl,yl,Lw]=upperIsA?[x1,y1,A,x2,y2,B]:[x2,y2,B,x1,y1,A];
  if(Math.abs(xl-xu)<2&&Lw.top-U.bot>0)return `M${x1} ${y1} L${x2} ${y2}`;
  const gap=Lw.top-U.bot;let pts:[number,number][];
  if(gap>40){
   const mid=(U.bot+Lw.top)/2+lo,xc=freeX(xl,U.bot+10,Lw.top-10,skip);
   if(xc===xl&&freeX(xu,U.bot+10,mid,skip)===xu)pts=[[xu,yu],[xu,mid],[xl,mid],[xl,yl]];
   else{const ch1=U.bot+14+lo,ch2=Lw.top-22+lo;pts=[[xu,yu],[xu,ch1],[xc,ch1],[xc,ch2],[xl,ch2],[xl,yl]];}
  }else{const ch=floorUnder(xu,xl,Math.min(A.top,B.top),Math.max(A.bot,B.bot),skip)+22+Math.abs(lo)+ln.lane*1.5;pts=[[xu,yu],[xu,ch],[xl,ch],[xl,yl]];}
  return roundPath(upperIsA?pts:pts.reverse(),14);  /* the path always runs a → b (traffic dots, end labels and tests rely on it) */
 }
 /** v32: service cords (power / console) on the 2D map run through the side channel of the device column — out of the
  PDU / console port sideways to the column's edge, along the edge on their own lane (power and console on opposite
  sides), and in under the target chassis to its inlet — instead of dropping straight down across the gear. */
 const svcLaneUse=useRef(new Map<string,number>()).current;
 function svcRoute(c:Cable,da:Device,db:Device,x1:number,y1:number,x2:number,y2:number):string|null{
  // service cords (power / console) use the same obstacle-aware search on their own lanes (offset from data lanes)
  const A=routeBox(da),B=routeBox(db),key=`${c.media}:${Math.round(Math.min(x1,x2)/120)}:${Math.round(Math.max(y1,y2)/120)}`,lane=svcLaneUse.get(key)??0;svcLaneUse.set(key,lane+1);
  const sk=(d:Device)=>[d.id,...(d.stackOn?[d.stackOn]:[]),...(stackedOn.get(d.id)??[])];
  if(segClear(x1,y1,x1,(y1+y2)/2,sk(da))&&segClear(x1,(y1+y2)/2,x2,(y1+y2)/2,[])&&segClear(x2,(y1+y2)/2,x2,y2,sk(db))&&Math.abs(y1-y2)>20)return roundPath([[x1,y1],[x1,(y1+y2)/2],[x2,(y1+y2)/2],[x2,y2]],6);
  const p=routeSearch(x1,y1,x2,y2,A,B,sk(da),sk(db),(c.media==='power'?3:-3)+(lane%4)*1.5,(lane%6)+(c.media==='power'?2:4));
  return p?roundPath(p,6):null;
 }

 /** v42: breakout fan-outs on the 2D map: the legs of one breakout cable leave their head port together as one thicker
     trunk to a moulded split boot ("×4"), then fan out to their own ports (the leg paths already run from the head port). */
 function breakoutFans(b:Board){
  const groups=new Map<string,{head:Endpoint;legs:Cable[]}>();
  for(const c of b.cables){if(!c.type||!BREAKOUT[c.type])continue;const h=breakoutHead(b,c);if(!h)continue;const k=`${h.device}|${h.port}`;const g=groups.get(k)??{head:h,legs:[]};g.legs.push(c);groups.set(k,g);}
  return [...groups.values()].map(({head,legs})=>{const hd=at(b,head.device);if(!hd||!ports(hd).includes(head.port))return null;const [x0,y0]=portCoords(hd,head.port),c0=legs[0],bo=BREAKOUT[c0.type!]!;
   // the legs run together from the head port; draw the trunk + split boot where they leave the head device's body
   const rp=routePts.get(c0.id),bx0=routeBox(hd),far=c0.a.device===head.device&&c0.a.port===head.port?c0.b:c0.a,fd=at(b,far.device),fy=fd?nodeCoords(fd)[1]:y0+40;
   let p:[number,number][]=rp&&rp.length>=2?(Math.hypot(rp[0][0]-x0,rp[0][1]-y0)<2?rp:[...rp].reverse()):[[x0,y0],[x0,fy]];
   let ex=x0,ey=y0,dx=0,dy=fy>=y0?1:-1;
   for(let k=1;k<p.length;k++){const [ax,ay]=p[k-1],[qx,qy]=p[k];if(qy>bx0.top&&qy<bx0.bot){continue;}const yEdge=qy>=bx0.bot?bx0.bot:bx0.top,t=qy===ay?1:Math.max(0,Math.min(1,(yEdge-ay)/(qy-ay)));ex=ax+(qx-ax)*t;ey=ay+(qy-ay)*t;const l=Math.hypot(qx-ax,qy-ay)||1;dx=(qx-ax)/l;dy=(qy-ay)/l;break;}
   if(ey===y0){ey=dy>0?bx0.bot:bx0.top;}
   const L=10,bx=ex+dx*L,by=ey+dy*L,col=CABLE_STYLE[c0.type!]?.color??'#334155',vert=Math.abs(dy)>=Math.abs(dx);void p;
   return <g key={`${head.device}|${head.port}`} className="breakout-fan" data-breakout-head={`${head.device}:${head.port}`} data-legs={legs.length} pointerEvents="none">
    <line x1={ex} y1={ey} x2={bx} y2={by} stroke={col} strokeWidth={4.2} strokeLinecap="round"/>
    <rect x={bx-(vert?4:6)} y={by-(vert?6:4)} width={vert?8:12} height={vert?12:8} rx={2.4} fill="#1f2937" stroke={col} strokeWidth={1}/>
    <text x={bx+(vert?6:0)} y={by+(vert?2.5:-6)} className="breakout-count">{`×${bo.legs}${legs.length<bo.legs?` (${legs.length} used)`:''}`}</text>
   </g>;});
 }
 /** Label anchor for a routed cable: the middle of its channel run. */
 function cableMid(c:Cable,x1:number,y1:number,x2:number,y2:number):[number,number]{const rp=routePts.get(c.id);if(rp&&rp.length>=4&&rp[0][0]===x1&&rp[0][1]===y1){let bi=1,bl=-1;for(let k=1;k<rp.length;k++){const l=Math.abs(rp[k][0]-rp[k-1][0]);if(rp[k][1]===rp[k-1][1]&&l>bl){bl=l;bi=k;}}return [(rp[bi][0]+rp[bi-1][0])/2,rp[bi][1]];}const da=at(board,c.a.device),db=at(board,c.b.device);if(!da||!db)return [(x1+x2)/2,(y1+y2)/2];const A=routeBox(da),B=routeBox(db),ln=cableLanes.get(c.id)??{lane:0,n:1},lo=(ln.lane-(ln.n-1)/2)*5,[U,L]=A.top<=B.top?[A,B]:[B,A],gap=L.top-U.bot;return [(x1+x2)/2,gap>40?(U.bot+L.top)/2+lo:Math.max(A.bot,B.bot)+26+Math.abs(lo)+ln.lane*1.5];}

 const stackCandidates=d?board.devices.filter(x=>x.id!==d.id&&!chain.some(m=>m.id===x.id)):[];
 const benchStacks=board.devices.filter(x=>!x.rack&&(!x.stackOn||Boolean(at(board,x.stackOn)?.rack)));
 const reduceMotion=typeof window!=='undefined'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const vw=BASE_W/cam2d.zoom,vh=BASE_H/cam2d.zoom;
 const practiceNext=nextPracticeLink(board);
 const toScreen=(sx:number,sy:number):[number,number]=>{const k=Math.min(mapSize.w/vw,mapSize.h/vh),ox=(mapSize.w-vw*k)/2,oy=(mapSize.h-vh*k)/2;return [ox+(sx-cam2d.x)*k,oy+(sy-cam2d.y)*k];};
 const focusDevice=focus?at(board,focus.kind==='device'?focus.id:focus.device):undefined;
 /* v77: the CLI at the bottom follows the selection while it is open, and a plain click on a device opens it (armCli) */
 const clickOpens=(id:string)=>clickOpensCli({place:cliPlace,onClick:cliClick,dockable:cliBottom&&!chassisOpen&&!worldMode,kind:cliKindOf(at(board,id)),dockOpen,dockShown,dockTab,tool:toolMode,busy:connecting||Boolean(pendingCable||heldOptic||ctx||diagramWiring)||autoCable!==undefined,simulating:simMode==='simulation',multi:multi.length});
 willOpen.current=clickOpens;
 cliFire.current=id=>{if(pick!==id||!clickOpens(id))return;
  if(!(dockShown&&cliDevId===id))showCli(id,false);};
 useEffect(()=>{if(!cliBottom||!dockShown||dockTab!=='console'||!pick||pick===cliDevId||cliKindOf(at(board,pick))==='none')return;putCli(pick,false);},[pick,dockShown,dockTab,cliBottom]); // eslint-disable-line react-hooks/exhaustive-deps
 /* "Working on" links: which open panel acts on which device (one accent per panel kind, shown on the map and in the panel) */
 /* one CLI at a time: a phone's sheet carried to a wide window, or an old way in, lands at the bottom too */
 useEffect(()=>{if(!cliBottom||!liveOpen||!focusDevice||cliKindOf(focusDevice)==='none')return;setLiveOpen(false);showCli(focusDevice.id);},[cliBottom,liveOpen,focusDevice?.id]); // eslint-disable-line react-hooks/exhaustive-deps
 const consoleDev=(()=>{if(cliBottom||!dockShown||dockTab!=='console')return undefined;const id=focus?('id' in focus?focus.id:focus.device):pick;const d=id?at(board,id):undefined;return d&&!isHost(d)&&d.kind!=='patch'?d.id:undefined;})();
 const links=worldMode||chassisOpen?[]:workLinks({...(focusDevice?{focus:{device:focusDevice.id,...(focus?.kind==='port'?{port:focus.port}:{})}}:{}),cli:liveOpen,tab:inspTab,...(consoleDev?{console:consoleDev}:{}),...(cliBottom&&dockShown&&dockTab==='console'&&cliDevId?{bottomCli:cliDevId}:{})});
 const linkFor=(panel:'inspector'|'console')=>links.find(l=>(panel==='console')===(l.panel==='console'||l.panel==='bottomcli'));
 const linkKey=links.map(l=>l.device).join('|');
 useEffect(()=>{setHotLink(hoverDev&&linkKey.split('|').includes(hoverDev)?hoverDev:null);},[hoverDev,linkKey]);
 let focusCard:ReactNode=null;
 const show2D=view==='network'?!net3d:!three;
 tour2d.current={show2D,view,board};
 const diagramShown=diagramOn&&view==='network'&&show2D&&!worldMode&&!chassisOpen;diagramShownRef.current=diagramShown;
 const diagramReplug=diagramShown&&replug&&pinCable?[...board.cables,...serviceCables(board)].find(c=>c.id===pinCable.id):undefined;
 const diagramWiring=Boolean(pendingCable||autoCable!==undefined||connecting||diagramReplug),diagramWiringDevice=diagramShown&&diagramWiring?at(board,diagramPortDevice):undefined;
 const diagramCableType=pendingCable?.type??diagramReplug?.type;
 const diagramReplugFrom=diagramReplug&&replug?diagramReplug[replug==='a'?'b':'a']:undefined;
 useEffect(()=>{if(!diagramShown||!diagramWiring)setDiagramPortDevice('');},[diagramShown,diagramWiring]);
 const diagramPortChoices=diagramWiringDevice?[...new Set([...ports(diagramWiringDevice),...servicePorts(diagramWiringDevice).map(p=>p.port)])]:[];
 function pickDiagramPort(device:string,port:string){
  const e={device,port};
  if(diagramReplug&&replug){const r=replugCable(diagramReplug.id,replug,e);setCableMsg(r.reason);note(r.reason);if(r.board){if(r.board!==board)update(r.board,r.reason);setReplug(null);setDiagramPortDevice('');}return;}
  setDiagramPortDevice('');setCablePt(null);const d=at(board,device),sp=servicePort(d,port);
  if(sp&&!diagramWiring){const c=serviceCables(board).find(c=>sameEndpoint(c.a,e)||sameEndpoint(c.b,e));if(c)selectDiagramCable(c.id,false);else if(d)selectDiagramDevice(d.id);return;}
  portTap(e);
 }
 function selectDiagramDevice(id:string){const d=at(board,id);if(!d)return;
  if(diagramWiring){setDiagramPortDevice(id);return;}
  if(toolTap(id))return;
  setSelCables([]);if(noNetCfg(d)){select(id);setFocus({kind:'device',id});setLiveOpen(false);setInspTab('physical');}else openConfig(id,'config');armCli(id);}
 function selectDiagramCable(id:string,shift:boolean,context=false){if(diagramWiring&&!context){note('Choose a far-end port or device, or press Esc to put the cable down.');return;}
  if(!serviceCables(board).some(c=>c.id===id)){openLink(id,{shift,openPanel:false});return;}
  if(!context&&toolMode==='delete'){removeSelection([],[id]);return;}
  setSelCables(cur=>toggleCableSelection(cur,id,shift));setMulti([]);setPick('');setFocus(null);setLiveOpen(false);setTraceId('');setPinCable({id});setCableMsg('');setReplug(null);}
 function openDiagramContext(e:React.MouseEvent,target:{kind:'device'|'port'|'cable'|'canvas';id?:string;port?:string;pt:{x:number;y:number}}){
  if(cancelHeldCable()){e.preventDefault();return;}
  if(target.kind==='cable'&&target.id&&serviceCables(board).some(c=>c.id===target.id)){e.preventDefault();selectDiagramCable(target.id,false,true);return;}
  if(target.kind==='port'&&target.port&&servicePort(at(board,target.id??''),target.port)){e.preventDefault();const e0={device:target.id!,port:target.port};const cord=serviceCables(board).find(c=>sameEndpoint(c.a,e0)||sameEndpoint(c.b,e0));if(cord)selectDiagramCable(cord.id,false,true);return;}
  onCtx(e,target);
 }
 const walkCableId=walk?(()=>{try{return resolveStepTarget(board,walk.procId,walk.i,walk.deviceId)?.cableId;}catch{return undefined;}})():undefined;
 const runTrace=traceId?traceRun(board,traceId):undefined,traceSet=new Set(runTrace?.hops.map(h=>h.cable.id)??[]);
 const committedBoard=board,logicV=logicVersion;
 // v32 perf: on large boards skip devices/cables more than one screen outside the view (they are re-included as soon
 // as the camera settles nearby). Small boards (tests, home/SMB labs) always render everything.
 // v36: cull off-screen gear in the rack elevation too (GB300 pod: ~20k SVG nodes at fit)
 const cullRect=(view==='network'&&board.devices.length>80||view==='dc'&&board.devices.length>40)&&mapSize.w>0?(()=>{const vw0=BASE_W/cam2d.zoom,vh0=BASE_H/cam2d.zoom,k=Math.min(mapSize.w/vw0,mapSize.h/vh0)||1,w=mapSize.w/k,h=mapSize.h/k,cx=cam2d.x+vw0/2,cy=cam2d.y+vh0/2;
  /* the SVG letterboxes (meet): the visible area can be wider/taller than the camera box — cull against what is on screen */
  return {x0:cx-w*.9,x1:cx+w*.9,y0:cy-h*.9,y1:cy+h*.9};})():null;
 const inCull=(d:Device)=>{if(!cullRect)return true;const [cx,cy]=nodeCoords(d),ps=panelSpec(d);return cx+ps.w/2>=cullRect.x0&&cx-ps.w/2<=cullRect.x1&&cy+ps.h/2>=cullRect.y0&&cy-ps.h/2<=cullRect.y1;};
 // v32 perf: device groups (with their ~30 port hit targets each) are cached elements — reused as-is while nothing they
 // draw changed, so hovers, drags, pans and inspector edits do not re-create ~25k SVG nodes. Handlers read the latest
 // state/functions through `live` at event time, so a reused element never acts on stale state.
 // v32 perf: cable elements are cached like devices — rebuilt only when the cable, its two devices, the routing
 // obstacles/lanes or a global display input changed (selection and hover never rebuild all 240 routes)
 const cabGK=JSON.stringify([view,dcSide,cableMode,logicV,reduceMotion,Math.min(mapSize.w/vw,mapSize.h/vh)>=.7,tool==='inspect'?chosenCable:'',hops.length,highlight.length,Boolean(traffic)]);
 /** what a cable's drawing reads from an end device: place, panel, port states shown on the cable (shut ports dash it) */
 const devGeo=(d?:Device)=>d?`${Math.round(d.x)},${Math.round(d.y)}|${d.rack??''}|${(d as {modelKey?:string}).modelKey??d.kind}|${d.disabled?.join(',')??''}|${d.power??''}|${d.name}`:'';
 const cabEl=(c:Cable,i:number,b:Board,make:()=>ReactNode)=>{const da=at(b,c.a.device),db=at(b,c.b.device);const ld=traffic?.links[c.id];
  /* v36: cached in every view and while traffic runs — the cable's own load is part of its key, so camera commits reuse every route */
  const k=cabGK+'|'+i+'|'+(highlight.includes(c.id)?1:0)+(selCables.includes(c.id)?'s':'')+(hops.some(h=>h.cable===c.id)?1:0)+(ld?`|${ld.util.toFixed(2)}:${Math.round(ld.aToBMbps)}:${Math.round(ld.bToAMbps)}:${Math.round(ld.dropsPps??0)}`:'');
  /* v48 re-check: a re-created but identical cable / device object (board normalisation after an edit) keeps its drawing */
  const hit=cabCache.current.get(c.id);if(hit&&(hit.c===c||hit.cj===JSON.stringify(c))&&(hit.a===da||hit.aj===devGeo(da))&&(hit.b===db||hit.bj===devGeo(db))&&hit.lanes===cableLanes&&hit.obs===routeObstacles&&hit.k===k){hit.c=c;hit.a=da;hit.b=db;return hit.el;}const el=make();cabCache.current.set(c.id,{c,a:da,b:db,cj:JSON.stringify(c),aj:devGeo(da),bj:devGeo(db),lanes:cableLanes,obs:routeObstacles,k,el});return el;};
 const cableLayer=(board=><>{board.cables.map((c,i)=>{
        if(cullRect){const da=at(board,c.a.device),db=at(board,c.b.device);if(da&&db){const [ax,ay]=nodeCoords(da),[bx,by]=nodeCoords(db);if(Math.max(ax,bx)<cullRect.x0||Math.min(ax,bx)>cullRect.x1||Math.max(ay,by)+200<cullRect.y0||Math.min(ay,by)>cullRect.y1)return null;}}
        return cabEl(c,i,board,()=>{
        const [x1,y1]=portCoords(at(board,c.a.device)!,c.a.port),[x2,y2]=portCoords(at(board,c.b.device)!,c.b.port);
        const verified=highlight.includes(c.id),down=!carrier(board,c)||hops.some(h=>h.cable===c.id&&!h.ok);
        let route=cableRoute(c,x1,y1,x2,y2,i);
        if(view==='dc'){
         // Structured cabling: out to the rack's vertical manager, up into the overhead tray, across, and down.
         const da=at(board,c.a.device)!,db=at(board,c.b.device)!,ra=board.racks.findIndex(r=>r.id===da.rack&&deviceUnits(da)>0),rb=board.racks.findIndex(r=>r.id===db.rack&&deviceUnits(db)>0);
         if(ra>=0&&rb>=0){const lane=(i%6)*3,mgr=(k:number)=>rackX0(board.racks[k],k)+fwOf(board.racks[k])+RAIL*2+5+lane,ty=TRAY_Y+3+lane*.6;
          const m1=mgr(ra),m2=mgr(rb);
          // Through the nearest horizontal cable manager in each rack (or the one the learner routed it through), then the vertical manager.
          const via=(c as {routeVia?:string[]}).routeVia,hcm=(k:number,y:number)=>{const rk=board.racks[k],cands=board.devices.filter(v=>v.rack===rk.id&&/^hcm-/.test(v.modelKey??'')&&dcPos.has(v.id));if(!cands.length)return undefined;const pin=via&&cands.find(v=>via.includes(v.id));if(pin)return dcPos.get(pin.id)![1];const ys=cands.map(v=>dcPos.get(v.id)![1]).sort((p,q)=>Math.abs(p-y)-Math.abs(q-y));return Math.abs(ys[0]-y)<=8*uhOf(rk)?ys[0]:undefined;};
          const h1=hcm(ra,y1),h2=hcm(rb,y2),inA=h1!==undefined?`L${x1} ${h1} L${m1} ${h1}`:`L${m1} ${y1}`,outB=(m:number)=>h2!==undefined?`L${m} ${h2} L${x2} ${h2} L${x2} ${y2}`:`L${m} ${y2} L${x2} ${y2}`;
          // Service loop: a coil of slack in the vertical manager just below the tray, so the cord can be re-terminated or moved later.
          const loop=(m:number,y:number)=>`L${m} ${y} a4.5 4.5 0 1 1 -0.01 0`;
          route=ra===rb?`M${x1} ${y1} ${inA} ${outB(m1)}`:`M${x1} ${y1} ${inA} ${loop(m1,ty+22)} L${m1} ${ty} L${m2} ${ty} ${loop(m2,ty+22)} ${outB(m2)}`;}
         else if((ra>=0)!==(rb>=0)){const lane=(i%6)*3,ty=TRAY_Y+3+lane*.6,[rx,ry,ox,oy,k]=ra>=0?[x1,y1,x2,y2,ra]:[x2,y2,x1,y1,rb],m=rackX0(board.racks[k],k)+fwOf(board.racks[k])+RAIL*2+5+lane;
          const p=`M${rx} ${ry} L${m} ${ry} L${m} ${ty} L${ox} ${ty} L${ox} ${oy}`;route=ra>=0?p:`M${x1} ${y1} L${x1} ${ty} L${m} ${ty} L${m} ${y2} L${x2} ${y2}`;}
        }
        const label=`${cableTitle(c)}: ${endpointLabel(board,c.a)} ↔ ${endpointLabel(board,c.b)}${mpoLine(c)?`\n${mpoLine(c)}`:''}${breakoutLine(board,c)?`\n${breakoutLine(board,c)}`:''}`; // v42: MPO build + breakout leg on hover
        const load=traffic?.links[c.id],lu=load?load.util:0,mbps=load?Math.max(load.aToBMbps,load.bToAMbps):0;
        return <g onContextMenu={e=>live.current.onCtx(e,{kind:'cable',id:c.id})} key={c.id} data-cable={c.id} data-util={load?lu.toFixed(2):undefined} data-end-a={`${c.a.device}:${c.a.port}`} data-end-b={`${c.b.device}:${c.b.port}`} role="button" tabIndex={0} aria-label={`Inspect ${label}`} className="direct-link" onPointerDown={ev=>{if(ev.button!==0)return;const L=live.current;ev.currentTarget.classList.add('is-pressed'); /* immediate (<1 frame) press feedback, no React render */
          if(L.view!=='dc'){L.mapCableDrag(ev,c.id);return;}L.routeDragStart(ev,c.id);}} onClick={ev=>{ev.currentTarget.classList.remove('is-pressed');if(routeDragged.current){routeDragged.current=false;return;}live.current.openLink(c.id,{shift:ev.shiftKey,openPanel:false});}} onPointerLeave={ev=>ev.currentTarget.classList.remove('is-pressed')} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();live.current.openLink(c.id,{openPanel:true});}}}>
         <title>{label}</title>
         <path d={route} className="cable-hit"/>
         {/* v49: a selected cable gets a wider translucent stroke along its own path (no box) */}{(tool==='inspect'&&chosenCable===c.id)||selCables.includes(c.id)?<path d={route} className={`cable-halo${selCables.includes(c.id)?' multi':''}`}/>:null}
         {/* cable label drawn in the label layer above devices */}
         <path d={route} style={(()=>{const k=cableColor(board,c,cableMode,cableMode==='speed'?portStatFn(board,at(board,c.a.device)!,c.a.port).speed/1000:undefined);return {stroke:down||verified?undefined:k.color,strokeDasharray:down?undefined:k.dash,...(down||verified?{}:{['--kd' as string]:cableOnDark(k.color)})};})()} data-seg={cableMode==='vlan'||cableMode==='subnet'||cableMode==='vrf'?cableColor(board,c,cableMode).label:undefined} className={`cable-route cable-${cableLegend(c)}${down?' down-cable':verified?' verified-cable':''}${tool==='inspect'&&chosenCable===c.id?' cable-selected':''}${selCables.includes(c.id)?' cable-multi':''}${traceSet.has(c.id)?' trace-run':''}${walkCableId===c.id?' walk-cable':''}${[hoverDev,focusDevice?.id].some(id=>id&&(c.a.device===id||c.b.device===id))?' cable-related':''}`}/>
         {view==='network'&&c.type&&Math.min(mapSize.w/vw,mapSize.h/vh)>=.7&&(()=>{const m=cableMech(c.type),w=Math.max(1.6,m.diameterMm*.42),bw=w*(m.medium==='fibre'||m.medium==='aoc'?1.9:1.5),L=m.medium==='dac'?9:m.medium==='copper'?11:13,col=cableColor(board,c,cableMode,cableMode==='speed'?portStatFn(board,at(board,c.a.device)!,c.a.port).speed/1000:undefined).color;
          /* the cable leaves each seated connector through its strain-relief boot, straight out of the jack, before it curves away */
          const chY=cableMid(c,x1,y1,x2,y2)[1],rp=routePts.get(c.id);return <g className="cable-boots" pointerEvents="none">{[[x1,y1],[x2,y2]].map(([bx,by],k)=>{const nb=rp&&rp.length>=3?(k===0?rp[1]:rp[rp.length-2])[1]:chY;const L2=(nb<by?-1:1)*L;return <g key={k}><path d={`M${bx} ${by} L${bx} ${by+L2}`} stroke="#0b0e10" strokeOpacity=".55" strokeWidth={bw+1.2} strokeLinecap="round"/><path d={`M${bx} ${by} L${bx} ${by+L2}`} stroke={col} strokeWidth={bw} strokeLinecap="round"/>{(m.connector==='lc-duplex'||m.connector==='mpo')&&<path d={`M${bx-bw*.22} ${by+L2*.35} L${bx-bw*.22} ${by+L2} M${bx+bw*.22} ${by+L2*.35} L${bx+bw*.22} ${by+L2}`} stroke="#fff" strokeOpacity=".45" strokeWidth=".6"/>}</g>;})}</g>;})()}
         {load&&mbps>0&&<path d={route} className="traffic-load" style={{stroke:utilColor(lu),strokeWidth:2+Math.min(7,lu*7)}}><title>{`${fmtMbps(load.aToBMbps)} → · ← ${fmtMbps(load.bToAMbps)} of ${fmtMbps(load.capacityMbps)} (${Math.round(lu*100)}%)${load.dropsPps?` · drops ${Math.round(load.dropsPps)} pps`:''}`}</title></path>}
         {load&&mbps>0&&!reduceMotion&&Array.from({length:Math.max(1,Math.min(5,Math.ceil(lu*5)))},(_,k)=><circle key={'t'+k} r="3.2" className="traffic-dot" style={{fill:utilColor(lu)}}><animateMotion dur={`${Math.max(.6,2.2-lu*1.4)}s`} begin={`${k*.35}s`} repeatCount="indefinite" path={load.aToBMbps>=load.bToAMbps?route:route} keyPoints={load.aToBMbps>=load.bToAMbps?'0;1':'1;0'} keyTimes="0;1" calcMode="linear"/></circle>)}
         {verified&&!down&&!reduceMotion&&<circle r="4.5" className="flow-dot"><animateMotion dur="1.3s" repeatCount="indefinite" path={route}/></circle>}
         {view==='network'&&(()=>{const da=at(board,c.a.device),db=at(board,c.b.device),ia=(da?.net?.ifaces?.[c.a.port] as {impair?:LinkImpair}|undefined)?.impair,ib=(db?.net?.ifaces?.[c.b.port] as {impair?:LinkImpair}|undefined)?.impair,imp=impairActive(ia)?ia:impairActive(ib)?ib:undefined;
          /* v38: an emulated WAN impairment is visible on the cable itself */
          if(!imp)return null;const [mx,my]=cableMid(c,x1,y1,x2,y2),t=`emulated · ${impairLabel(imp)}`,ks=Math.min(mapSize.w/BASE_W,mapSize.h/BASE_H)*cam2d.zoom||1,fs=Math.max(9,Math.min(26,10/Math.max(ks,.2))),w=t.length*fs*.56+fs*1.4;
          return <g className={`impair-tag${(imp.lossPct??0)>=100?' down':''}`} pointerEvents="none"><rect x={mx-w/2} y={my-fs*1.05} width={w} height={fs*1.7} rx={fs*.85}/><text x={mx} y={my+fs*.3} textAnchor="middle" style={{fontSize:`${fs.toFixed(1)}px`}}>{t}</text></g>;})()}
        </g>;});
       })}{view!=='dc'&&breakoutFans(board)}</>)(mapBoard);
 function trayItemProps(item:LibraryItem){
  const startCoach=()=>view==='dc'?showCoach('rack',COACH_TEXT.rack.title,COACH_TEXT.rack.body,{action:'drag-to-rack'}):showCoach('device',COACH_TEXT.device.title,COACH_TEXT.device.body);
  const kbMove=(g:NonNullable<typeof ghost>,x:number,y:number)=>{const r=mapStage.current?.getBoundingClientRect();if(!r)return;const nx=Math.max(8,Math.min(r.width-8,x)),ny=Math.max(8,Math.min(r.height-8,y)),q=clientToSvg(r.left+nx,r.top+ny);setGhost({...g,x:nx,y:ny,sx:q?.x,sy:q?.y});};
  return {
  onPointerDown:(e:React.PointerEvent<HTMLButtonElement>)=>{if(e.button!==0)return;paletteDrag.current={item,pid:e.pointerId,sx:e.clientX,sy:e.clientY,moved:false};e.currentTarget.setPointerCapture(e.pointerId);},
  onPointerMove:(e:React.PointerEvent<HTMLButtonElement>)=>{const g2=paletteDrag.current;if(!g2||g2.pid!==e.pointerId)return;if(!g2.moved&&Math.hypot(e.clientX-g2.sx,e.clientY-g2.sy)<6)return;if(!g2.moved){startCoach();ghostKey.current='';}g2.moved=true;const r=mapStage.current?.getBoundingClientRect(),q=clientToSvg(e.clientX,e.clientY);if(!r)return;
   const x=e.clientX-r.left,y=e.clientY-r.top,inMap=x>=0&&y>=0&&x<=r.width&&y<=r.height;
   // Only a change of verdict (in/out of map, or a different rack slot in Data Center) re-renders the board; plain motion is a style write.
   const tg=view==='dc'&&q?rackTarget(libDevice(g2.item),q.x,q.y,board):null,k=`${inMap}|${tg?`${tg.i}:${tg.unit}:${tg.side??''}:${tg.why}`:''}`;
   if(k!==ghostKey.current||!ghostEl.current){ghostKey.current=k;setGhost({item:g2.item,x,y,sx:q?.x,sy:q?.y});}else{ghostEl.current.style.left=`${x}px`;ghostEl.current.style.top=`${y}px`;}},
  onPointerUp:(e:React.PointerEvent<HTMLButtonElement>)=>{const g2=paletteDrag.current;paletteDrag.current=null;setGhost(null);if(!g2||g2.pid!==e.pointerId)return;if(g2.moved&&mapStage.current)dropPalette(e.clientX,e.clientY,g2.item);else addDevice(g2.item.kind,undefined,g2.item.model);},
  onPointerCancel:()=>{paletteDrag.current=null;setGhost(null);},
  onBlur:()=>{setGhost(g=>g?.kb?null:g);},
  // Keyboard alternative: Space picks up (ghost appears mid-map), arrows move it (Shift = faster), Enter or Space drops, Esc cancels.
  onKeyDown:(e:React.KeyboardEvent<HTMLButtonElement>)=>{
   const g=ghost?.kb&&ghost.item.label===item.label&&ghost.item.model===item.model?ghost:null;
   if(g){const step=e.shiftKey?64:16;
    if(e.key.startsWith('Arrow')){e.preventDefault();e.stopPropagation();kbMove(g,g.x+(e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0),g.y+(e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0));return;}
    if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();const r=mapStage.current?.getBoundingClientRect();setGhost(null);if(r)dropPalette(r.left+g.x,r.top+g.y,item);return;}
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setGhost(null);note(`${item.label} put back in the library.`);return;}
   }
   if(e.key===' '){e.preventDefault();const r=mapStage.current?.getBoundingClientRect();if(!r){addDevice(item.kind,undefined,item.model);return;}startCoach();const base={item,x:r.width/2,y:r.height/2,kb:true};kbMove(base,base.x,base.y);note(`Picked up ${item.label}. Arrow keys move it (Shift = faster), Enter places it, Esc puts it back.`);return;}
   if(e.key==='Enter'){e.preventDefault();addDevice(item.kind,undefined,item.model);}},
 };}
 function trayCableProps(type:CableType){return {
  onPointerDown:(e:React.PointerEvent<HTMLButtonElement>)=>{if(e.button!==0)return;cableDrag.current={type,pid:e.pointerId,sx:e.clientX,sy:e.clientY,moved:false};try{e.currentTarget.setPointerCapture(e.pointerId);}catch{/* synthetic */}},
  onPointerMove:(e:React.PointerEvent<HTMLButtonElement>)=>{const g2=cableDrag.current;if(!g2||g2.pid!==e.pointerId)return;if(!g2.moved&&Math.hypot(e.clientX-g2.sx,e.clientY-g2.sy)<6)return;if(!g2.moved){setAutoCable(undefined);setPendingCable({type:g2.type,from:null});setFocus(null);coachForCable(g2.type);}g2.moved=true;const r=mapStage.current?.getBoundingClientRect();if(r){const q=diagramShownRef.current?null:clientToSvg(e.clientX,e.clientY);const mag=q?magneticTarget(q,g2.type,null):null;if(mag){const [sx,sy]=toScreen(mag.cx,mag.cy);setCableGhost({type:g2.type,x:sx,y:sy,snapped:true,snapLabel:endpointLabel(board,mag.endpoint)});}else{setCableGhost({type:g2.type,x:e.clientX-r.left,y:e.clientY-r.top,snapped:false});}}},
  onPointerUp:(e:React.PointerEvent<HTMLButtonElement>)=>{const g2=cableDrag.current;cableDrag.current=null;setCableGhost(null);try{e.currentTarget.releasePointerCapture(e.pointerId);}catch{/* ignore */}if(!g2||g2.pid!==e.pointerId)return;if(g2.moved){if(mapStage.current)dropCable(e.clientX,e.clientY,g2.type);else{clearMagSnap();setPendingCable(null);setCablePt(null);note(`Click ${CABLE_TYPES[g2.type].label} in the tray, then click two ports in 3D.`);}}else if(pendingCable?.type===g2.type){cancelHeldCable();}else{clearMagSnap();setAutoCable(undefined);setPendingCable({type:g2.type,from:null});setCablePt(null);setFocus(null);coachForCable(g2.type);note(`Holding ${CABLE_TYPES[g2.type].label}: move over a fitting port to snap and click, then the far end (Esc or empty space cancels).`);}},
  onPointerCancel:()=>{cableDrag.current=null;setCableGhost(null);clearMagSnap();setPendingCable(p=>p&&!p.from?null:p);},
  onLostPointerCapture:()=>{cableDrag.current=null;setCableGhost(null);clearMagSnap();},
  // Keyboard pickup gives the same feedback as the mouse: status line, first-use coach, put-back on a second press.
  onKeyDown:(e:React.KeyboardEvent<HTMLButtonElement>)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(pendingCable?.type===type){cancelHeldCable();return;}clearMagSnap();setAutoCable(undefined);setPendingCable({type,from:null});setCablePt(null);setFocus(null);coachForCable(type);note(`Holding ${CABLE_TYPES[type].label}: Tab to a highlighted port and press Enter, then the far-end port. Esc puts it back.`);}},
 };}
 function setCareerOpen(v:boolean){if(v&&!career&&onNavigate){onNavigate('career');return;}setCareerOpenRaw(v);if(!v&&career)onNavigate?.('network');}
 /** First run "do it for me": address the first two computers (192.168.1.10/.11 /24) so the ping step can succeed. */
 function firstRunAssist(step:string){if(step!=='configure')return;let n=10;const hosts=board.devices.filter(d=>isHost(d)&&d.kind!=='ap');
  const nb={...board,devices:board.devices.map(d=>{if(!hosts.slice(0,2).includes(d)||hostAddressOf(d).ip)return d;const ip=`192.168.1.${n++}`;return {...d,net:{...(d.net??{}),host:{mode:'static' as const,ip,mask:'255.255.255.0'}}} as Device;})};
  update(nb,'Addresses filled in: 192.168.1.10 and 192.168.1.11 (mask 255.255.255.0). Same subnet, so they can reach each other.');}
 // the ladder folds to its pill as soon as the learner gets to work (selects something), so it never covers the build
 useEffect(()=>{if(pick)setLadderFolded(true);},[pick]);
 /** Open an item of learn's ladder: a Day-one lesson (guide panel), a career level, a How-to, an exercise or a Protocol Lab. */
 function openLadderItem(it:LadderItem){if(it.kind!=='lab')setLearnHost(null);
  if(it.kind==='dayone'){try{runGuideObject(dayOneHowTo(it.ref));}catch(e){note(`Could not open the lesson: ${(e as Error).message}`);}return;}
  if(it.kind==='career'){setCareerOpen(false);startCareerLevel(it.ref as CareerLevelId);return;}
  if(it.kind==='howto'){startHowTo(it.ref as ScenarioId);return;}
  if(it.kind==='exercise'){const ex=findEx(it.ref);if(ex)startExercise(ex);else note(`Exercise ${it.title} is not available.`);return;}
  if(it.kind==='lab'){setLearnHost('protolab',it.ref);return;}}
 /** learn's progress (Day one / labs / how-tos) lives beside the exercise and career progress */
 function learnDone(kind:'dayOne'|'labs'|'howtos',id:string){setProgressRaw(cur=>{const n=markLearn(cur as LearnProgress,kind,id) as Progress;if(n!==cur)saveProgress(n);return n;});}
 /** Run a learn guide object (How-to shaped: start() board + steps) in the shared guide panel. */
 function runGuideObject(g:unknown){try{const h=g as NonNullable<typeof howto>;clearGuideSession(h.id);const b=(h as {start?:()=>Board}).start?.();if(b)replace(b,`Lesson: ${(h as {title?:string}).title??'guide'}`,'lab',Boolean((h as {keepUnsaved?:boolean}).keepUnsaved));setLearnHost(null);setGuide(null);setHowto(h);}catch(e){note(`Could not start the lesson: ${(e as Error).message}`);}}
 function startCareerLevel(id:CareerLevelId){
  setCareerOpen(false);
  if(id==='ai-pod'){loadLab('gb300-pod');return;}
  try{const tier=id==='data-center'?'data-center':id;const p=planNetwork(defaultRequest(tier as never),{unconfigured:true});tidyNext.current=false;
   // v33: the start notice says honestly what is already done and names the first real task; the level starts scoring now
   const steps=p.buildGuide??[];let summary='Follow the build guide to bring it alive.';try{summary=levelStartSummary(p.board,steps);}catch{/* keep default */}
   // laptops / phones join Wi-Fi by hand in a level (Desktop → Wi-Fi), as a learner would on site
   let lb=p.board;try{lb=learnerWifi(p.board);}catch{/* keep planner board */}
   replace(lb,`Level started: ${CAREER_LEVELS.find(l=>l.id===id)?.title}. ${summary}`);if(steps.length)setGuide({title:p.title,steps});window.setTimeout(()=>fitRef.current(),160);
   setProgressRaw(cur=>{const n=startLevel(cur as CareerProgress,id) as Progress;saveProgress(n);return n;});}catch(e){note(`Could not start the level: ${(e as Error).message}`);}
 }
 /** v38: start a how-to scenario as an unconfigured build with its step-by-step guide (learn/howtos.ts, planner scenarios). */
 function startHowTo(id:ScenarioId,mode:'simple'|'expert'='simple',vendor?:HowToVendor){
  setHowtoOpen(false);
  try{const h=buildHowTo(id,mode,vendor?{vendor}:{}),start=h.start!(),steps=toBuildSteps(h,start,mode),info=scenarioInfo(id),p={board:start,title:h.title};tidyNext.current=false;let lb=p.board;try{lb=learnerWifi(p.board);}catch{/* keep planner board */}
   let summary='Follow the guide step by step.';try{summary=levelStartSummary(p.board,steps);}catch{/* keep default */}
   replace(lb,`How-to: ${h.title||info?.title||id}. ${summary}`); /* the built how-to's own title: per-vendor (VRRP on Arista/Juniper/Aruba) */setGuide(null);setHowto(h);window.setTimeout(()=>fitRef.current(),160);}catch(e){note(`Could not start the how-to: ${(e as Error).message}`);}
 }
 /** v38: the data-center build guide on the board's DC site (a new site when there is none), in the Data Center view. */
 function startDcGuide(mode:'simple'|'expert'){
  dismissToolboxes('guide');setHowtoOpen(false);
  try{let b=board,sid=board.sites?.find(s=>s.kind==='datacenter')?.id;if(!sid){const r=addDcSite(board,'Data center');b=r.board;sid=r.siteId;}
   const h=dcHowTo(b,sid,mode);if(b!==board)update(b,'Added a data-center site for the build guide.');setGuide(null);setHowto(h);location.hash='datacenter';}catch(e){note(`Could not start the data-center guide: ${(e as Error).message}`);}
 }
 /** v38: File ▸ Export ▸ Data-center design package — every file from dc/package.ts in one ZIP, or the printable
     design-package.html in a new tab (Print to PDF from there). */
 function exportDesignPackage(printable:boolean){
  const sid=dcSiteId??board.sites?.find(x=>x.kind==='datacenter')?.id;if(!sid){note('Add a data-center site first (Data Center ▸ Data hall floor plan).');return;}
  let pk:ReturnType<typeof designPackage>;try{pk=designPackage(board,sid);}catch(e){note(`Could not build the design package: ${(e as Error).message}`);return;}
  if(!pk){note('The data-center site has no floor-plan model yet — open Data hall floor plan to start one.');return;}
  const slug=pk.title.replace(/[^\w-]+/g,'-').replace(/^-|-$/g,'').toLowerCase()||'design-package';
  if(printable){const html=pk.files['design-package.html']??Object.entries(pk.files).find(([n])=>n.endsWith('.html'))?.[1];if(!html){note('The package has no printable HTML.');return;}
   const w=window.open(URL.createObjectURL(new Blob([html],{type:'text/html'})),'_blank');note(w?`Opened ${pk.title} — use Print ▸ Save as PDF.`:'The browser blocked the new tab — allow pop-ups for this page, or export the ZIP.');return;}
  let dg:string|undefined;try{dg=renderDiagramSvg(board,{rt,title:pk.title});}catch{dg=undefined;}
  const data=zipFiles([...Object.entries(pk.files).map(([name,text])=>({name,data:text})),...(dg?[{name:'diagram.svg',data:dg}]:[])]);const url=URL.createObjectURL(new Blob([data as BlobPart],{type:'application/zip'}));
  const a=document.createElement('a');a.href=url;a.download=`${slug}.zip`;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),4000);
  note(`Exported ${pk.title}: ${Object.keys(pk.files).length} files (${Object.keys(pk.files).join(', ')}).`);}
 /* v76: a place starts as an empty building in the 3D city; its guide adds the network step by step. v78: handsOn stages the server room unconfigured on the 2D map for real CLI reps. */
 const [placeUi,setPlaceUi]=useState<'open'|'folded'|'closed'>('open'),[placeHandsOn,setPlaceHandsOn]=useState(false),[bootcampOpen,setBootcampOpen]=useState(false),[bootcampUi,setBootcampUi]=useState<'open'|'folded'|'closed'>('open'),[liveImportTab,setLiveImportTab]=useState<'cli'|'json'|'collector'|null>(null),[bulkFor,setBulkFor]=useState<{hub?:string}|null>(null),[askOpen,setAskOpen]=useState(false);
 const refitIfUnmoved=()=>{const f=lastFit.current,c=camRef.current;if(!f||!(Math.abs(f.zoom-c.zoom)<.002&&Math.abs(f.x-c.x)<2&&Math.abs(f.y-c.y)<2))return;window.setTimeout(()=>fitRef.current(),120);};
 function startBootcampTrack(trackId:BootcampTrackId,moduleIdx=0){const spec=bootcampTrack(trackId);if(!spec)return;tidyNext.current=false;setBootcampOpen(false);setHowtoOpen(false);setLearnHost(null);setHowto(null);setGuide(null);setExState(null);replace(bootcampJumpTo(trackId,moduleIdx),moduleIdx===0?`${spec.title}: all 11 rack devices live & blank — start Module 1 in the bottom CLI.`:`${spec.title}: Modules 1–${moduleIdx} pre-configured as baseline — ready for Module ${moduleIdx+1}.`);setPdus([]);setSimEvents([]);setSimCursor(-1);rt.clearArp();stockLab.current=true;setBootcampUi('open');ensureNetView();setNet3d(false);setDiagramOn(false);window.setTimeout(()=>fitRef.current(),160);}
 function openPlace(id:PlaceId,handsOn=false){const p=placeSpec(id);if(!p)return;tidyNext.current=false;setHowtoOpen(false);setPlaceHandsOn(handsOn);const b0=handsOn?stageUnconfigured(id,startPlace(id),'core'):startPlace(id);replace(b0,handsOn?`${p.site.name}: server room staged unconfigured for hands-on CLI. Configure EDGE-1 and CORE-1 by hand, then load & tweak onto their twins.`:`${p.site.name}: the empty building. The guide builds the network step by step.${board.devices.length?' Ctrl+Z (or File ▸ Restore previous workspace) brings back your previous workspace.':''}`);setPdus([]);setSimEvents([]);setSimCursor(-1);rt.clearArp();stockLab.current=true;setPlaceUi('open');if(handsOn){ensureNetView();setNet3d(false);setDiagramOn(false);window.setTimeout(()=>fitRef.current(),160);}else{setWorldIn3D(true);window.setTimeout(()=>onNavigate?.('world'),0);}}
 const openPasteFor=(deviceId:string,sourceId?:string,script?:string,targetRef?:Device)=>{openCLI(deviceId);setPastePreset({nonce:Date.now()+Math.random(),deviceId,sourceId,script,targetRef});};
 const placeItems:MenuItem[]=[...PLACES.map(p=>({label:p.title,run:()=>openPlace(p.id)}) as MenuItem),...(board.place&&placeUi!=='open'?['-' as MenuItem,{label:`Show the guide for ${placeSpec(board.place.id)?.site.name??'this place'}`,run:()=>setPlaceUi('open')} as MenuItem]:[])];
 const openPlaceRef=useRef(openPlace);openPlaceRef.current=openPlace;
 useEffect(()=>{const f=(e:Event)=>openPlaceRef.current((e as CustomEvent<PlaceId>).detail);window.addEventListener('atlas:place',f);return()=>window.removeEventListener('atlas:place',f);},[]);
 /** the small sample boards: drawn where they were made, and fitted like the labs */
 function loadSample(b:Board,message:string){swapFit.current=true;replace(unoverlap(b),message);}
 function loadLab(id:string){const l=LAB_PRESETS.find(x=>x.id===id);if(!l)return;if(l.place){openPlace(l.place);return;} /* v37 UX-21: a built-in lab can always be reloaded — edits are "modified", not "not exported" */const msg=view==='dc'?l.message.replace(/\s*The racks are in Data Center → Rack elevation\./,''):l.message; /* already there */tidyNext.current=view==='network'&&!l.keepLayout;if((l.keepLayout&&view==='network')||view==='dc')window.setTimeout(()=>fitRef.current(),120); /* DC elevation: fit every rack on load */replace(l.make(),msg+(board.devices.length?' Ctrl+Z (or File ▸ Restore previous workspace) brings back your previous workspace.':''));setPdus([]);setSimEvents([]);setSimCursor(-1);rt.clearArp();stockLab.current=true;}
 boardRef.current=board;
 const poseStore=useRef(createStore<Scene3dPose|null>(null)).current,drag3d=useRef(createStore<number|null>(null)).current;
 /** A part dragged in a 3D view: feeds the open bench's drag-in step, or (pulled out ≥ 1 cm with no bench open) starts that part's removal. */
 function onPartDrag3d(deviceId:string,part:'optic'|'psu'|'fan'|'module',slot:string|number,deltaM:number){
  const j=swapRef.current;if(j){if(j.deviceId===deviceId&&j.part===part&&String(j.slot)===String(slot))drag3d.set(deltaM);return;}
  if(deltaM<.01)return;const dv=at(board,deviceId);if(!dv)return;
  if(part==='optic'){const pt=String(slot),cur=portOptic(dv,pt);if(isCagePort(dv,pt)&&cur&&cur!=='empty')opticSwap(dv,pt,'empty');return;}
  const n=Number(slot);
  if(part==='psu'){const list=psuBaysOf(dv).map(b=>({slot:b.slot,installed:b.slot===n?false:b.installed,failed:b.slot===n?false:b.failed,...(b.model?{model:b.model}:{})}));if(psuBaysOf(dv).find(b=>b.slot===n)?.installed)patch(dv.id,{hw:{...dv.hw,psus:list}},`${dv.name}: PSU ${n} removed.`);return;}
  if(part==='fan'){const list=fanBaysOf(dv).map(f=>({slot:f.slot,installed:f.slot===n?false:f.installed,failed:f.failed}));if(fanBaysOf(dv).find(f=>f.slot===n)?.installed)patch(dv.id,{hw:{...dv.hw,fans:list}},`${dv.name}: fan ${n} removed.`);}
 }
 const benchPose=(p:{out:number;latch:{part:string;deg:number;open:boolean};led?:'off'|'green'|'amber'|'red'|'blue'}|null)=>{const j=swapRef.current;poseStore.set(p&&j?{deviceId:j.deviceId,part:j.part,slot:j.slot,pose:p}:null);};
 function commitPan(pd:{cx:number;cy:number;moved:boolean;dx?:number;dy?:number;cam?:Cam}|null){const sv=diagram.current;if(sv){sv.classList.remove('is-panning');const host=sv.parentElement;if(host){host.style.backgroundColor='';host.style.backgroundImage='';host.style.backgroundSize='';host.style.backgroundPosition='';host.style.backgroundRepeat='';}sv.style.background='';}
  if(pd?.moved)settleLive(); /* the pan already lives in the camera layer: commit it once */}
 useEffect(()=>{if(careerOpen||failOpen)setProcOpen(null);},[careerOpen,failOpen]);
 useEffect(()=>{if(buildGuide){setProcOpen(null);setWalk(null);}},[buildGuide]);
 useEffect(()=>{document.querySelectorAll('.walk-target').forEach(e=>e.classList.remove('walk-target'));const t=walkTarget;if(!t)return;
  const mark=(els:Element[])=>els.forEach(e=>e.classList.add('walk-target'));
  if(t.kind==='psu'||t.kind==='fan'){const re=t.kind==='psu'?new RegExp(`^PSU ${t.slot}(?!\\d)`):new RegExp(`^Fan( tray)? ${t.slot}(?!\\d)`,'i');const cards=[...document.querySelectorAll('.an-hw > *')].filter(e=>re.test((e.textContent??'').trim()));mark(cards.length?cards.slice(0,1):[...document.querySelectorAll('aside button')].filter(e=>re.test((e.textContent??'').trim())).slice(0,1));if(cards[0]&&!cards[0].getAttribute('data-walk-seen')){cards[0].setAttribute('data-walk-seen','1');cards[0].scrollIntoView({block:'center',behavior:motionReduced()?'auto':'smooth'});}}
  if(t.kind==='menu'&&t.menu?.length){const top=t.menu[0];mark([...document.querySelectorAll('[role=menuitem]')].filter(e=>(e.textContent??'').trim()===top||(t.menu!.length>1&&(e.textContent??'').trim().startsWith(t.menu![t.menu!.length-1].slice(0,18)))));}
  if(t.kind==='tab'&&t.tab)mark([...document.querySelectorAll('[role=tab]')].filter(e=>(e.getAttribute('aria-label')??e.textContent??'').trim()===t.tab));
 });
 useEffect(()=>{monitorFrames();const st=document.documentElement.style;st.setProperty('--atlas-spring-snappy',springCss(SPRING.snappy));st.setProperty('--atlas-spring-settle',springCss(SPRING.settle));st.setProperty('--atlas-spring-gentle',springCss(SPRING.gentle));},[]);
 useEffect(()=>{if(!portFlash)return;const id=window.setTimeout(()=>whenSettled(()=>setPortFlash(null)),2600);return ()=>window.clearTimeout(id);},[portFlash]);
 // Spring settle: the dropped device falls the last few px into place (individual `translate` composes with the SVG transform attribute).
 useEffect(()=>{if(!settle)return;const el=diagram.current?.querySelector(`[data-device="${CSS.escape(settle)}"]`);if(el){el.classList.add('dnd-settle');// map: drop the last few px; rack: slide in along the rails (away from the viewer, so it shrinks to true size)
   if(view==='dc')springElement(el,{scale:'1.07',opacity:.85},{scale:'1',opacity:1},SPRING.seat);else springElement(el,{translate:'0px -18px'},{translate:'0px 0px'},SPRING.settle);window.setTimeout(()=>el.classList.remove('dnd-settle'),motionReduced()?0:560);}setSettle('');},[settle]);
 // Unplug pull-out: remember cables that just disappeared (a handful at a time — not a lab reload).
 useEffect(()=>{const now=new Map(board.cables.map(c=>[c.id,c]));const prev=prevCables.current;prevCables.current=now;if(!prev)return;const gone=[...prev.values()].filter(c=>!now.has(c.id));if(gone.length&&gone.length<=4){const t=Date.now();unplugged.current=[...unplugged.current.filter(u=>t-u.t<700),...gone.map(c=>({c,t}))];setFxTick(n=>n+1);}},[board.cables]);
 // The coach belongs to the carry: it stays while something is held, then leaves shortly after the drop so it never sits over the work.
 const carrying=Boolean(ghost||cableGhost||pendingCable||wireDrag);
 useEffect(()=>{if(!dndCoach)return;const id=window.setTimeout(()=>whenSettled(()=>setDndCoach(null)),carrying?16000:1400);return ()=>window.clearTimeout(id);},[dndCoach,carrying]);
 /* The lab's own tidy slides the gear and writes the new spots when it lands. The fit below can run before that (its timer and the slide both take
    420 ms), and then frames the old spots: some gear opened off the map. So the map is fitted again on the spots that were written. */
 const tidyFit=useRef(false);
 useEffect(()=>{if(!tidyFit.current||layoutTw.current)return;tidyFit.current=false;if(show2D&&board.devices.length&&(()=>{const L=camLive.current,f=lastFit.current,c=L?.cam;return L?Boolean(L.glide||c&&f&&Math.abs(f.zoom-c.zoom)<.002&&Math.abs(f.x-c.x)<2&&Math.abs(f.y-c.y)<2)/* a fit that has arrived but is not committed yet */:atFit();})())fitRef.current();});
 useEffect(()=>{if(tidyNext.current&&board.devices.length){tidyNext.current=false;tidyLayout(true);tidyFit.current=true;window.setTimeout(()=>fitRef.current(),420);}});
 // Simulation: light the cables the PDU has crossed so far, and reveal the outcome only when playback reaches the end.
 useEffect(()=>{
  if(simMode!=='simulation')return;
  const seen=simEvents.slice(0,simCursor+1);setHighlight([...new Set(seen.filter(e=>e.cable&&e.action!=='drop').map(e=>e.cable!))]);
  if(simEvents.length&&simCursor>=simEvents.length-1){const p=pdus.find(x=>x.pending&&x.events===simEvents);if(p){setPdus(v=>v.map(x=>x.id===p.id?{...x,pending:false}:x));if(p.ok&&p.kind==='ICMP'){const dstIp=targetIp(p.dst);if(dstIp)emitCommand(p.src,`ping ${dstIp}`,`Reply from ${dstIp}: bytes=32 time<1ms TTL=64`);}note(`${p.kind==='ICMP'?'':p.kind+' '}${p.srcName} → ${p.dstName}: ${p.ok?'Successful':'Failed'}${p.ok?'':' — '+(p.info||p.events.find(e=>e.action==='drop')?.reason||'no reply')}`);}}
 },[simCursor,simEvents,simMode]);
 function startExercise(ex:Exercise){
  // The new attempt is not a revision of the named project we just resumed.
  setProjectId(undefined);setProjectName(ex.title);setProjectNotes('');
  tidyNext.current=false;replace(ex.setup(),`Exercise: ${ex.title}. ${ex.summary} Tasks are in the floating exercise panel and check themselves as you work.`,'exercise');
  setExState({id:ex.id,startedAt:Date.now(),open:true});setGuideOpen(true);
  const exFlows=EXERCISE_FLOWS[ex.id];if(exFlows){setFlows(exFlows);setTrafficOn(true);setTrafficOpen(true);}else setTrafficOn(false);setPdus([]);setSimEvents([]);setSimCursor(-1);rt.clearArp();window.setTimeout(()=>fitRef.current(),60);
 }
 useEffect(()=>{if(loadError){note(loadError);loadError='';}},[]);
 useEffect(()=>{const s=loadExerciseState();if(s?.fresh){const ex=findEx(s.id);if(ex)startExercise(ex);}},[]);
 function runSolution(sol:NonNullable<ExerciseTask['solution']>[number]){
  const dv=at(board,sol.device);if(!dv){note('That device is not in this topology any more — restart the exercise.');return;}
  if(sol.mode==='cli'){runCommands({device:dv.id,lines:sol.lines});return;}
  if(sol.mode==='host'){let b=board,out:string[]=[];for(const line of sol.lines){const r=hostCommand(b,rt,dv.id,line);b=r.board;out.push(r.output.split('\n')[0]);}update(b,`${dv.name}: ran ${sol.lines.join('; ')}`);select(dv.id);setFocus({kind:'device',id:dv.id});setLiveOpen(false);setInspTab('desktop');}
 }
 function focusDeviceWithBeacon(id:string,opts?:{port?:string;label?:string}){
  const dv=at(board,id);if(!dv)return;
  if(opts?.port&&ports(dv).includes(opts.port))inspectPort({device:dv.id,port:opts.port});
  else select(dv.id);
  const badge=opts?.label??`→ ${dv.name}${opts?.port?` · ${realPortName(dv,opts.port)}`:''}`;
  if(worldMode||!show2D){
   void tour.focusDevice(dv.id);
   note(`Focused ${dv.name}.`);
   return;
  }
  if(diagramShownRef.current){
   cameraApi.current?.focus(dv.id);
   window.setTimeout(()=>{const el=document.querySelector(`svg.diagram-svg [data-dev="${dv.id}"]`);if(el)ringElement(el,badge,6000);},40);
   note(`Focused ${dv.name} — highlighted on the diagram.`);
   return;
  }
  if(view==='dc'&&dcFloor)setDcFloor(false);
  // Frame into the unobstructed free space beside any open Guide / Configure / CLI panels, pulse & ring unmistakably
  guideFrame(dv.id);
  tourPulse([dv.id]);
  window.setTimeout(()=>{
   const el=(opts?.port?document.querySelector(`[data-port="${dv.id}:${opts.port}"]`):null)||document.querySelector(`[data-device="${dv.id}"]`);
   if(el)ringElement(el,badge,6000);
  },360);
  note(`Focused ${dv.name} — highlighted on the map.`);
 }
 function exerciseFocus(f:NonNullable<ExerciseTask['focus']>){const dv=at(board,f.device);if(!dv)return;
  if(!(f.port&&ports(dv).includes(f.port))){setFocus({kind:'device',id:dv.id});setLiveOpen(false);}
  focusDeviceWithBeacon(dv.id,{port:f.port});
  // v37 LRN-8: a task without an explicit focus.open opens the view its solution uses on that device (console for CLI work, Desktop for host work)
  const tk=exTask&&exTask.focus&&exTask.focus.device===f.device&&exTask.focus.port===f.port?exTask:undefined,sol=tk?.solution?.find(x=>x.device===f.device),open=f.open??(sol?.mode==='cli'?'cli':sol?.mode==='host'?'desktop':undefined);
  if(open==='cli')window.setTimeout(()=>openCLI(dv.id),0);else if(open==='desktop')window.setTimeout(()=>openConfig(dv.id,'desktop'),0);}
 // Hover pop-ups get out of the way: they fade after 2.5 s and come back when you hover something else.
 /* v40: 3D port hover → the port card beside the projected socket (viewport rect → scene coordinates) */
 const cable3dView=useCable3dMode(); // v41: View ▸ 3D cables
 const [port3d,setPort3d]=useState<{device:string;port:string;rect:{x:number;y:number;w:number;h:number}}|null>(null);
 // Cable interaction state is declared above both the Diagram and 3D consumers.
 /* Task 0 (Ian): a context switch puts every open tool away (rules: ui/contextSwitch.ts). Declared after the last tool's state; only
    handlers and effects call dismissToolboxes, so every setter exists by then. Each closer is that tool's own cancel. */
 const academyOwn=useRef(false); /* the Academy's own ticket board is loading: its kept ticket stays */
 const exLive=useRef(resume?.exLive??false); /* an exercise is running on this board (nextExerciseLive): mid-exercise ⌥G only uncovers its panel */
 const closeTool:Record<ToolOverlay,()=>void>={instrument:()=>setInstr(null),traffic:()=>setTrafficOpen(false),osi:()=>setOsiOpen(null),path:()=>setPathFrom(null),explain:()=>setExplain(null),inspect:()=>setInspectId(''),planner:()=>setPlannerOpen(false),failureLab:()=>setFailOpen(false),aiJob:()=>setAiOpen(false),unifi:()=>setUnifiFor(null),configDiff:()=>setDiffFor(''),history:()=>setHistoryOpen(false),highlightSettings:()=>setHlOpen(false),complexPdu:()=>setComplexPdu(null),contextMenu:()=>setCtx(null),cable:()=>{setCable3d(null);setPinCable(null);setReplug(null);},pendingCable:()=>{setPendingCable(null);setCablePt(null);setCableGhost(null);clearMagSnap();setWhy3d('');},autoCable:()=>setAutoCable(undefined),toolMode:()=>{setToolMode('select');setPduFrom('');},heldOptic:()=>{setHeldOptic(null);setOptTarget('');},portSel:()=>setPortSel([]),swapJob:()=>{pickAfter.current=null;setSwapJob(null);}};
 function dismissToolboxes(k:SwitchKind){setTucked(null);exLive.current=nextExerciseLive(exLive.current,k);const r=dismissFor(k,{dockOpen,dockTab,simMode});r.overlays.forEach(o=>closeTool[o]());if(r.closeDock){stowDock();setDockTab('console');} /* v77: back to the slim bar, on the CLI */if(r.learnPanels){setHowtoOpen(false);setLearnHost(null);setCareerOpen(false);}if(r.closeExercisePanel&&guideOpen){setGuideOpen(false);if(exState)setExState({...exState,open:false});}if(r.forgetTicket&&!academyOwn.current)forgetTicket();}
 /** ⌥G / Learn ▸ Guided exercises / the welcome card: the exercise panel opens in front of a clean screen (closing it is a plain toggle) */
 function openExercisePanel(){dismissToolboxes(exState&&exLive.current?'exercise-resume':'exercise-panel');setGuideOpen(true);} /* mid-exercise ⌥G only uncovers the panel: the learner's dock, instrument and armed cable stay */
 // a World / Data Center / Network Builder switch clears armed tools and the right-side panels (not on mount: the restored dock stays)
 const viewSeen=useRef(false);useEffect(()=>{if(!viewSeen.current){viewSeen.current=true;return;}dismissToolboxes('view');},[viewProp]);
 /** v69: Clicking blank space on the canvas automatically minimizes / tucks away open menus & drawers WITHOUT cancelling any in-progress work, and remembers a 1-click Resume chip. */
 function tuckBlankCanvas(){
  setModPick(null);
  const fDevId=focus?('id' in focus?focus.id:focus.device):undefined;
  const fDevName=fDevId?at(board,fDevId)?.name:undefined;
  const tp=pickTuckedPanel({
   tools,
   toolStep:tool,
   toolStepLabel:workflow.find(([k])=>k===tool)?.[1]??'Tools',
   focusDeviceId:fDevId,
   focusDeviceName:fDevName,
   focusPort:focus?.kind==='port'?focus.port:undefined,
   liveOpen,
   learnHost:learnHost==='coach'&&coachEntry.tab==='ccna'?'ccna':learnHost,
   careerOpen,
   howtoOpen,
   guideOpen,
   hasExercise:Boolean(exState),
   plannerOpen,
   failOpen,
   aiOpen,
   trafficOpen,
   osiOpen,
   pathFrom,
   inspectId:inspectId||undefined,
   inspectDeviceName:inspectId?at(board,inspectId)?.name:undefined,
   historyOpen,
   unifiFor,
  });
  if(tp)setTucked(tp);
  if(tools)setTools(false);
  setFocus(null);setLiveOpen(false);
  setMulti([]);setSelCables([]);setPinCable(null);setReplug(null);setTraceId('');
  if(dockOpen)setDockMinimize(n=>n+1);if(cliBottom&&dockTab==='console'&&dockShown)stowDock(); /* the CLI goes back to its bar; the device, the session and a half-typed line are kept */
  if(typedHow||buildHow)setGuideCollapse(n=>n+1);
  if(missionRef&&!missionFolded)setMissionFolded(true);
  if(guideOpen)setGuideOpen(false);
  if(learnHost)setLearnHost(null);
  if(careerOpen)setCareerOpen(false);
  if(howtoOpen)setHowtoOpen(false);
  if(plannerOpen)setPlannerOpen(false);
  if(failOpen)setFailOpen(false);
  if(aiOpen)setAiOpen(false);
  if(trafficOpen)setTrafficOpen(false);
  if(osiOpen)setOsiOpen(null);
  if(historyOpen)setHistoryOpen(false);
  if(unifiFor)setUnifiFor(null);
  if(unsavedOpen)setUnsavedOpen(false);
  if(bellOpen)setBellOpen(false);
  if(hlOpen)setHlOpen(false);
  if(explain)setExplain(null);
  if(inspectId)setInspectId('');
  if(pathFrom!==null)setPathFrom(null);
 }
 function resumeTucked(){
  if(!tucked)return;
  const tp=tucked;setTucked(null);
  if(tp.kind==='workflow'){setStep(tp.step as Step);return;}
  if(tp.kind==='focus'){if(at(board,tp.deviceId)){select(tp.deviceId);setFocus(tp.port?{kind:'port',device:tp.deviceId,port:tp.port}:{kind:'device',id:tp.deviceId});setLiveOpen(tp.liveOpen);}return;}
  if(tp.kind==='learn'){withViewTransition(()=>{setLearnHostRaw(tp.panel==='ccna'?'coach':tp.panel);currentPanel.current?.(tp.panel);},{kind:'screen'});return;}
  if(tp.kind==='career'){setCareerOpen(true);return;}
  if(tp.kind==='howto'){setHowtoOpen(true);return;}
  if(tp.kind==='exercise'){openExercisePanel();return;}
  if(tp.kind==='planner'){setPlannerOpen(true);return;}
  if(tp.kind==='fail'){setFailOpen(true);return;}
  if(tp.kind==='ai'){setAiOpen(true);return;}
  if(tp.kind==='traffic'){setTrafficOpen(true);return;}
  if(tp.kind==='osi'){setOsiOpen({from:tp.from,to:tp.to});return;}
  if(tp.kind==='path'){setPathFrom(tp.from);return;}
  if(tp.kind==='inspect'){if(at(board,tp.deviceId))setInspectId(tp.deviceId);return;}
  if(tp.kind==='history'){setHistoryOpen(true);return;}
  if(tp.kind==='unifi'&&at(board,tp.deviceId)){setUnifiFor(tp.deviceId);}
 }
 useEffect(()=>{if(tools||focus||learnHost||careerOpen||howtoOpen||guideOpen||plannerOpen||failOpen||aiOpen||trafficOpen||osiOpen||pathFrom!==null||inspectId||historyOpen||unifiFor)setTucked(null);},[tools,focus,learnHost,careerOpen,howtoOpen,guideOpen,plannerOpen,failOpen,aiOpen,trafficOpen,osiOpen,pathFrom,inspectId,historyOpen,unifiFor]);
 /** v42: 3D box select → the shared selection set (same merge rules as the 2D marquee) */
 const onBoxSelect3d=(r:{ids:string[];op:'replace'|'add'|'sub';fully:boolean})=>{if(r.op==='replace'&&!r.ids.length){tuckBlankCanvas();return;}
  const base0=multi.length?multi:pick&&r.op!=='replace'?[pick]:[],nm=r.op==='add'?[...new Set([...base0,...r.ids])]:r.op==='sub'?base0.filter(x=>!r.ids.includes(x)):r.ids;
  setMulti(nm);setSelCables([]);if(nm.length===1)select(nm[0]);
  note(nm.length?`Selected ${nm.length} device${nm.length===1?'':'s'} in 3D — drag one to move them together on the bench, Delete removes them, Esc clears.`:(r.fully?'Nothing fully inside the box (drag right-to-left to pick everything it touches).':'Nothing touches the box.'));};
 const onCableHover3d=useCallback((id:string|null,pt?:{x:number;y:number})=>{setCable3d(id&&pt?{id,pt}:null);},[]);
 const onCableClick3d=useCallback((id:string,pt?:{x:number;y:number})=>{setPinCable({id,pt});setSelCables([id]);setReplug(null);setCableMsg('');setCable3d(null);},[]);
 const onPortHover3d=useCallback((device:string,port:string|null,rect?:{x:number;y:number;w:number;h:number})=>{setPort3d(port&&rect?{device,port,rect}:null);},[]);
 const hoverKey=`${hoverDev}|${hoverPort?.device??''}:${hoverPort?.port??''}|${hover3d?.id??''}|${port3d?.device??''}:${port3d?.port??''}`; // v40: a new 3D port hover (DC hall too) re-arms the tips
 useEffect(()=>{setTipsHidden(false);if(hoverKey==='|:||:')return;const tm=window.setTimeout(()=>whenSettled(()=>setTipsHidden(true)),2500);return()=>window.clearTimeout(tm);},[hoverKey]);
 function unplug(cid:string){const c=board.cables.find(x=>x.id===cid);if(!c)return;update({...board,cables:board.cables.filter(x=>x.id!==cid)},`Unplugged ${endpointLabel(board,c.a)} ↔ ${endpointLabel(board,c.b)}.`);}
 function duplicateDevice(id:string){const v=at(board,id);if(!v)return;if(board.devices.length>=MAX_DEVICES)return note(`The lab supports up to ${MAX_DEVICES} devices.`);const copy={...v,id:key(),name:`${v.name} copy`,x:v.x+40,y:v.y+40,rack:'',unit:1,stackOn:undefined};update({...board,devices:[...board.devices,copy as Device]},`Duplicated ${v.name} (configuration copied, no cables).`);}
 function mountTo(id:string,rackId:string){const r=placeOnRackWithAutoShelf(board,id,rackId);if(r.ok)update(r.board,r.message);else note(r.message);}
 function mountInNewRack(id:string,std:'eia19'|'orv3'='eia19'){if(board.racks.length>=12)return note('Up to 12 racks.');const n=`${std==='orv3'?'ORv3':'Rack'} ${String.fromCharCode(65+board.racks.length)}`,rid=key(),u=std==='orv3'?24:42;const bWithRack:Board={...board,racks:[...board.racks,{id:rid,name:n,units:u,...(std==='orv3'?{standard:'orv3' as const}:{})}]};const r=placeOnRackWithAutoShelf(bWithRack,id,rid);update(r.board,r.ok?`Created ${n} and ${r.message[0].toLowerCase()+r.message.slice(1)}`:`Created ${n} (${r.message})`);}
 function nudgeRack(id:string,dir:1|-1){const r=nudgeDeviceUnit(board,id,dir);if(r.issue)note(r.issue);else update(r.board,`Moved ${at(board,id)?.name??'device'} ${dir>0?'up':'down'} to U${r.unit}.`);}
 function unrack(id:string){const r=unrackDevice(board,id);update(r.board,r.message);}
 function stackOnto(childId:string,ontoId:string){const target=at(board,ontoId);if(!target)return;const child=at(board,childId);if(!child)return;const res=view==='dc'&&target.rack&&deviceUnits(child)>0?stackAboveInRack(board,childId,ontoId):placeOnStack(board,childId,ontoId);update(res.board,res.message);}
 function autoConnect(a:string,z:string){const r=autoLink(board,a,z);if(!r.board){note(r.reason);return;}update(r.board,`${r.reason}${r.seated?.length?` Seated ${r.seated.join(' and ')}.`:''}`);}
 /* v50: an explicit open (Configure, CLI, a port's settings — button, menu, palette) always brings the Configure panel up:
    un-minimized, a floating panel back inside the window, scrolled into view and focused. Passive opens (a click that
    selects) keep the learner's earlier minimize. */
 function revealInspector(focusConsole=false){if(!tools)setTools(true);
  setWs(l=>{const f=l.inspector.float,W=window.innerWidth,H=window.innerHeight,w=Math.min(f.w,W-16),h=Math.min(f.h,H-72);
   return {...l,inspector:{...l.inspector,collapsed:false,float:{x:Math.max(8,Math.min(f.x,W-w-8)),y:Math.max(56,Math.min(f.y,H-h-8)),w,h}}};});
  window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>{const el=panelEls.current.inspector??document.querySelector<HTMLElement>('.dock-inspector');if(!el)return;
   el.scrollIntoView({block:'nearest',inline:'nearest'});const keep=keepFocus.current||document.activeElement?.tagName==='CANVAS';keepFocus.current=false;if(keep)return; /* a 3D canvas keeps its camera keys */
   const t=(focusConsole?el.querySelector<HTMLInputElement>('#live-cli-input:not([disabled]), .term-row input:not([disabled])'):null)??el.querySelector<HTMLElement>('.di-id')??el.querySelector<HTMLElement>('[role=tab][aria-selected=true]');t?.focus({preventScroll:true});}));}
 // Keep only live return addresses for this board. On a workspace switch the old focus may still be
 // present for one render; don't record it as a tool opened in the destination.
 function workDevice(t:WorkTarget){const d=t.generation===boardGen?at(board,t.device):undefined;return d&&(!t.port||ports(d).includes(t.port))?d:undefined;}
 useLayoutEffect(()=>{pruneWork(t=>Boolean(workDevice(t)));},[board,boardGen]);
 const workView=view==='dc'?'datacenter':'network',lastWorkView=useRef(viewProp);
 const workDeviceId=focusDevice?.id,workPort=focus?.kind==='port'?focus.port:undefined;
 const workDockDevice=cliBottom?cliDevId??'':workDeviceId||pick,workDockKept=!cliBottom||cliTabs.some(t=>t.id===cliDevId&&t.keep),lastDockView=useRef(viewProp);
 useLayoutEffect(()=>{
  const changed=lastWorkView.current!==viewProp;lastWorkView.current=viewProp;
  if(changed||worldMode||career||chassisOpen)return;
  const d=workDeviceId?at(board,workDeviceId):undefined;
  if(d)rememberWork({generation:boardGen,view:workView,device:d.id,name:d.name,pane:liveOpen?'cli':inspTab,...(!liveOpen&&workPort?{port:workPort}:{})});
 },[viewProp,career,chassisOpen,workDeviceId,workPort,liveOpen,inspTab,boardGen]);
 useLayoutEffect(()=>{
  const changed=lastDockView.current!==viewProp;lastDockView.current=viewProp;
  if(changed||worldMode||career||floorMode||chassisOpen||(cliBottom?!dockShown:!dockOpen)||dockTab!=='console'||!workDockKept)return;
  const d=at(board,workDockDevice);if(d&&(cliBottom||!isHost(d))&&d.kind!=='patch')rememberWork({generation:boardGen,view:workView,device:d.id,name:d.name,pane:cliBottom?'bottom-cli':'dock-console'});
 },[viewProp,career,floorMode,chassisOpen,dockOpen,dockShown,dockTab,workDockDevice,workDockKept,cliBottom,boardGen]);
 useEffect(()=>{
  if(!workRequest||workRequest.view!==workView||worldMode||career)return;
  onWorkHandled?.(workRequest);
  const d=workDevice(workRequest);if(!d){note('That panel is no longer available on this lab.');return;}
  // Do not replay a lab launch, a command, or a click. Restore UI only; close transient panels that cover it.
  panelFlags.forEach(([k,o,hide])=>{if(o&&k!=='learn'&&k!=='career')hide();});setLearnHostRaw(null);
  setCtx(null);setCheckOpen(false);select(d.id);
  if(workRequest.pane==='bottom-cli'){if(view==='dc')setDcFloor(false);if(cliPlace==='bottom'&&desk){showCli(d.id);return;}}
  if(workRequest.pane==='dock-console'){
   if(view==='dc')setDcFloor(false);
   setFocus(null);setLiveOpen(false);openDock('console');return;
  }
  setFocus(workRequest.port?{kind:'port',device:d.id,port:workRequest.port}:{kind:'device',id:d.id});
  if(workRequest.port)setConfigPort(workRequest.port);
  if(workRequest.pane==='cli'&&cliBottom){setFocus(null);setLiveOpen(false);showCli(d.id);return;}
  setLiveOpen(workRequest.pane==='cli'||workRequest.pane==='bottom-cli');
  if(workRequest.pane!=='cli'&&workRequest.pane!=='bottom-cli')setInspTab(workRequest.pane);
  revealInspector(true);
 },[workRequest]); // one explicit request after the destination mounts
 function openConfig(id:string,tab:'physical'|'config'|'desktop'='config'){select(id);setFocus({kind:'device',id});setLiveOpen(false);setInspTab(tab);revealInspector();}
 // v33 (DC): power gear opens on its Facility tab when it gets focus; Physical stays one click away
 const focusId=focus&&focus.kind==='device'?focus.id:'';
 const priorFocus=useRef(resume?.focus);
 useEffect(()=>{const restored=priorFocus.current===focus;priorFocus.current=undefined;if(restored)return;const d=focusId?at(board,focusId):undefined;if(d&&hasFacilityPanel(d))setInspTab('config');},[focusId]); // eslint-disable-line react-hooks/exhaustive-deps
 const focusDevKey=focus?('id' in focus?focus.id:focus.device):'';
 useEffect(()=>{setUnifiStandalone(false);},[focusDevKey]);
 async function openFile(f:File){try{if(f.size>6_000_000)throw new Error('Project file is larger than 6 MB.');const parsed=parseProjectFile(await f.text(),f.name);const entry=saveRecentProject(parsed.name,parsed.board,{notes:parsed.notes,level:parsed.level??level});setProjectId(entry.id);setProjectName(entry.name);setProjectNotes(entry.notes??'');replace(parsed.board,`Opened “${entry.name}”: ${parsed.board.devices.length} devices, ${parsed.board.cables.length} links. Added to Recent Projects.`,'open');}catch(err){note(err instanceof Error?err.message:'Unable to read project file.');}}
 /* Handle StartScreen / top-bar project-open, quick-start templates, and feedback requests via fresh ref (no stale closures) */
 const openReqRef=useRef<(req:OpenProjectRequest)=>void>(()=>{});
 openReqRef.current=(req:OpenProjectRequest)=>{
  if(req.kind==='dialog'){setProjectsOpen(true);return;}
  if(req.kind==='lab'){setProjectId(undefined);setProjectName(req.name);setProjectNotes('');loadLab(req.labId);return;}
  if(req.kind==='blank'){setProjectId(undefined);setProjectName(req.name);setProjectNotes('');replace(blank(),'Started a blank canvas. Add devices from the device library.','new');return;}
  if(req.kind==='recent'){const p=getRecentProject(req.id);if(!p)return;try{const nb=loadProjectBoard(p);setProjectId(p.id);setProjectName(p.name);setProjectNotes(p.notes??'');exportedBoard.current=nb;replace(nb,`Opened “${p.name}” (${nb.devices.length} devices, ${nb.cables.length} links).`,'open');}catch{/* */}return;}
  setProjectId(req.id);setProjectName(req.name);setProjectNotes(req.notes??'');exportedBoard.current=req.board;replace(req.board,`Opened “${req.name}” (${req.board.devices.length} devices, ${req.board.cables.length} links).`,'open');
 };
 useEffect(()=>{
  const pending=consumeOpenProject();if(pending)openReqRef.current(pending);
  const unsub=subscribeOpenProject(r=>{consumeOpenProject();openReqRef.current(r);});
  const onFb=()=>setFeedbackOpen(true);
  window.addEventListener('atlas:open-feedback',onFb);
  return()=>{unsub();window.removeEventListener('atlas:open-feedback',onFb);};
 },[]);
 function onCtx(e:React.MouseEvent,c:Omit<Ctx,'x'|'y'>){e.preventDefault();e.stopPropagation();dismissHoverNow();setCtx({...c,x:e.clientX,y:e.clientY});}
 function chooseTool(m:ToolMode){
  setToolMode(m);setPduFrom('');if(m!=='inspect')setInspectId('');
  const tips:Record<ToolMode,string>={select:'Select: click to configure, drag to move.',pan:'Pan: drag anywhere to move the view.',inspect:'Inspect: click a device to see its ARP, MAC and routing tables.',delete:'Delete: click a device to remove it (Undo in the status bar).',note:'Note: click the map to drop a note; double-click a note to edit it.',pdu:'Send test ping: click the source device, then the destination.'};
  note(tips[m]);
 }
 /* v48 re-check P0-1: finding "which device has this address" by calling targetIp() on EVERY device built an engine context per
    device (~28 ms each: a host ping froze a 2000-device world for ~57 s). Resolve it from the packet's own events (the device
    that replied / received), then from a name, then only among devices whose saved settings mention the address. */
 function deviceByAddr(addr:string,ev?:readonly {device:string;action:string}[]):Device|undefined{const a=addr.toLowerCase();
  const byName=board.devices.find(v=>v.id===addr||v.name.toLowerCase()===a);if(byName)return byName;
  const rep=ev?.find(e=>e.action==='reply')?.device??ev?.filter(e=>e.action==='receive').at(-1)?.device;const r=rep?at(board,rep):undefined;if(r&&targetIp(r.id)===addr)return r;
  if(!/^[0-9a-f.:]+$/i.test(addr))return undefined;const cand=board.devices.filter(v=>JSON.stringify(v).includes(addr));return cand.find(v=>targetIp(v.id)===addr);}
 function targetIp(id:string){const h=rt.hostAddress(board,id);if(h.ip)return h.ip;return rt.ipBrief(board,id).find(r=>r.ip&&r.ip!=='unassigned'&&r.status==='up')?.ip??rt.ipBrief(board,id).find(r=>r.ip&&r.ip!=='unassigned')?.ip;}
 function recordTraffic(src:string,dst:string,kind:PduRecord['kind'],res:{events:SimEvent[];ok:boolean;output:string[]},info?:string){
  const s1=at(board,src),d1=at(board,dst);const rec:PduRecord={pending:simMode==='simulation'&&res.events.length>0&&res.ok&&!info,num:pdus.length,id:pduSeq.current++,src,dst,srcName:s1?.name??src,dstName:d1?.name??dst,kind,ok:res.ok,info,time:new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'}),events:res.events,output:res.output};
  setPdus(p=>[...p,rec].slice(-30));setSelPdu(rec.id);showEvents(res.events);
  if(simMode!=='simulation'){const links=[...new Set(res.events.filter(e=>e.cable&&e.action!=='drop').map(e=>e.cable!))];setHighlight(links);}
 }
 /** Realtime / Simulation from any control (menu, corner switch, keyboard) — always with the same feedback. */
 /* v48 re-check 2: Simulation opens the dock on its tab; Realtime puts the dock back the way it was (closed, or on its earlier tab) */
 const dockBeforeSim=useRef<{open:boolean;tab:DockTab;min:boolean}|null>(null);
 function switchSim(m:'realtime'|'simulation'){setSimMode(m);setSimPlaying(false);if(m==='simulation'){if(simMode!=='simulation')dockBeforeSim.current={open:dockOpen,tab:dockTab,min:dockOpen&&!dockShown};setSimCursor(-1);openDock('sim');}else{const was=dockBeforeSim.current;dockBeforeSim.current=null;if(was){if(!was.open)setDockOpen(false);else{setDockTab(was.tab);if(was.min)stowDock();}}setHighlight([]);setPdus(v=>v.map(x=>x.pending?{...x,pending:false}:x));}
  note(m==='simulation'?'Simulation mode: traffic pauses at every hop. Use Send test ping (P), Simulate ▸ Complex PDU…, or ping from a device; step with ▶| in the Simulation tab.':'Realtime mode: traffic completes instantly; the event log keeps running.');}
 /** File ▸ Import / Export entries provided by the interop module when it is present (Packet Tracer XML, .pkt…). */
 const interopMods=import.meta.glob('./interop/menu.ts',{eager:true}) as Record<string,{interopMenu?:(k:'import'|'export',ctx:{board:Board;replace:(b:Board,m:string)=>void;note:(m:string)=>void})=>MenuItem[]}>;
 function interopItems(k:'import'|'export'):MenuItem[]{const mod=Object.values(interopMods)[0];if(mod?.interopMenu)try{return mod.interopMenu(k,{board,replace,note});}catch{/* interop not ready */}
  return [{label:k==='import'?'Packet Tracer XML / .pkt…':'Packet Tracer XML / .pkt…',disabled:true,title:'Packet Tracer interchange is being added (clean-room, see the audit §5)'}];}
 // ── PDU list / scenarios / complex PDUs ──
 function fireSpec(sp:ComplexSpec,edit?:number){const src=at(board,sp.src);if(!src)return;
  const dstDev=board.devices.find(v=>v.id===sp.dst||v.name.toLowerCase()===sp.dst.toLowerCase()),target=dstDev?targetIp(dstDev.id)||dstDev.name:sp.dst,dstId=dstDev?.id??sp.dst;
  let res:{events:SimEvent[];ok:boolean;output:string[]};let info:string|undefined;
  if(sp.proto==='ICMP'){const r=rt.ping(board,src.id,target,{count:1,size:sp.size,ttl:sp.ttl});res=r;arpNoteCard(r);if(!r.ok)info=r.events.find(e=>e.action==='drop')?.reason;}
  else{const req=(rt as unknown as {request?:(b:Board,f:string,q:{app:string;target:string;port?:number})=>{events:SimEvent[];ok:boolean;output:string[];app?:{ok:boolean;summary:string}}}).request;
   if(!req){note('The application engine is not loaded.');return;}const r=req(board,src.id,{app:sp.proto.toLowerCase(),target,port:sp.port});res={events:r.events,ok:Boolean(r.app?.ok??r.ok),output:r.output};info=r.app?.summary;}
  if(edit!==undefined)setPdus(p=>p.filter(x=>x.id!==edit));
  recordTraffic(src.id,dstId,sp.proto,res,info);
  const id=pduSeq.current-1;setPdus(p=>p.map(x=>x.id===id?{...x,periodic:sp.periodic,spec:sp} as PduRecord:x));
  if(sp.periodic){const t=window.setInterval(()=>{if(!gestureActive())fireAgain(id);},sp.periodic*1000); /* skip a periodic fire while the camera moves */periodicTimers.current.set(id,t);}
  note(`${sp.proto} ${src.name} → ${dstDev?.name??sp.dst}: ${res.ok?'Successful':'Failed'}${!res.ok&&info?` — ${info}`:''}`);}
 function fireAgain(id:number){const p=pdusRef.current.find(x=>x.id===id) as (PduRecord&{spec?:ComplexSpec})|undefined;if(!p)return;
  if(p.spec){const sp=p.spec,src=at(boardRef.current??board,sp.src);if(!src)return;}
  const sp:ComplexSpec=p.spec??{proto:p.kind==='TRACE'||p.kind==='DHCP'?'ICMP':p.kind,src:p.src,dst:p.dst,ttl:32,size:32};
  // re-fire updates the row in place (Last status / Time), Packet Tracer style
  const before=pduSeq.current;fireSpec({...sp,periodic:undefined});setPdus(list=>{const fresh=list.find(x=>x.id===before);if(!fresh)return list;return list.filter(x=>x.id!==before).map(x=>x.id===id?{...x,ok:fresh.ok,info:fresh.info,time:fresh.time,events:fresh.events,pending:fresh.pending}:x);});}
 const pdusRef=useRef<PduRecord[]>([]);pdusRef.current=pdus;
 useEffect(()=>()=>{for(const t of periodicTimers.current.values())window.clearInterval(t);},[]);
 function deletePdu(id:number){const t=periodicTimers.current.get(id);if(t){window.clearInterval(t);periodicTimers.current.delete(id);}setPdus(p=>p.filter(x=>x.id!==id));}
 /** PT parity batch 2b: one round of the control plane's own frames, played in Simulation like any PDU */
 function captureHellos(){const r=rt.protocolHellos(board);if(simMode!=='simulation')switchSim('simulation');else openDock('sim');setSimEvents(r.events);setSimCursor(-1);setSimPlaying(r.events.length>0);
  note(r.events.length?`Protocol hellos: ${r.output.filter(x=>!/: 0 frames/.test(x)).join(' · ')}`:'No protocol hellos: nothing on this board runs STP, CDP, LLDP, HSRP, VRRP, RIP, EIGRP or OSPF yet.');}
 function switchScenario(id:string){scenarioPdus.current.set(scenario,pdus);setPdus(scenarioPdus.current.get(id)??[]);setScenario(id);setSimEvents([]);setSimCursor(-1);}
 const scenarioItems:MenuItem[]=[...scenarios.map(sc=>({label:sc.name,checked:sc.id===scenario,run:()=>switchScenario(sc.id)}) as MenuItem),'-',{label:'New scenario',run:()=>{const id='s'+Date.now().toString(36),n={id,name:`Scenario ${scenarios.length}`};setScenarios(v=>[...v,n]);switchScenario(id);note(`${n.name}: an empty PDU list.`);}}];
 function showEvents(ev:SimEvent[]){setSimEvents(ev);if(simMode==='simulation'){setSimCursor(-1);setSimPlaying(ev.length>0);}else setSimCursor(ev.length-1);}
 function runPdu(src:string,dst:string){
  const ip=targetIp(dst),d1=at(board,dst),s1=at(board,src);
  if(!ip){note(`${d1?.name??dst} has no IP address. Give it one in Config (or Desktop → IP Configuration) first.`);return;}
  if(!targetIp(src)){note(`${s1?.name??src} has no IP address to send from.`);return;}
  const r=rt.ping(board,src,ip,{count:1});recordTraffic(src,dst,'ICMP',r);arpNoteCard(r);if(r.ok){setPingedOk(true);if(simMode!=='simulation')emitCommand(src,`ping ${ip}`,`Reply from ${ip}: bytes=32 time<1ms TTL=64`);}
  const why=r.reason??r.events.filter(e=>e.action==='drop'&&!/^not flooded out /.test(e.reason??'')&&e.kind!=='ARP').at(-1)?.reason??'no reply'; /* the engine's verdict for the lost echo, never a flood copy held back by STP */
  if(simMode==='simulation'){note(`PDU from ${s1?.name} to ${d1?.name} (${ip}) is queued: press Play or Step to follow every frame.`);return;}
  note(`${s1?.name} → ${d1?.name} (${ip}): ${r.ok?'Successful':'Failed'}${r.ok?'':` — ${why}${/ARP/i.test(why)?' Send it again: the ARP reply is now cached.':''}`}`);
 }
 /** v37: the engine explains a cold-ARP first-echo loss (result.note): show it as a teaching card, once per board change */
 function arpNoteCard(r:unknown){const n=(r as {note?:string}|undefined)?.note;if(!n)return;teachN.current++;
  whenSettled(()=>setTeach({card:{title:'First echo lost to ARP',what:n,why:'The first packet to a new next hop waits for an ARP reply (IP → MAC); devices drop or queue it meanwhile. The answer is cached, so the next ping is clean.',layer:2,concept:'ARP',tryNext:'Ping again',topics:['arp']},n:teachN.current,quiz:false}));}
 /** Returns true when the active tool consumed the click. */
 function toolTap(id:string){
  if(toolMode==='select'||toolMode==='pan'||toolMode==='note')return false;
  const dv=at(board,id);if(!dv)return true;
  if(toolMode==='delete'){removeById(id);return true;}
  if(toolMode==='inspect'){setInspectId(id);return true;}
  if(toolMode==='pdu'){if(!pduFrom){setPduFrom(id);note(`Source ${dv.name}. Now click the destination.`);}else if(pduFrom===id){setPduFrom('');note('PDU cancelled.');}else{runPdu(pduFrom,id);setPduFrom('');}return true;}
  return false;
 }
 function openWorldTarget(target:WorldTarget){
  const a=planWorkspaceArrival(board,target,{bench3D:net3d,racks3D:three,dcFloor});if(!a)return;
  const id=a.ids[0];select(id??'');setFocus(a.openInspector&&id?{kind:'device',id}:null);setMulti(a.ids.length>1?a.ids:[]);setLiveOpen(false);
  if(a.page==='datacenter'){setDcSitePick(a.siteId);setDcFloor(a.surface==='floor');if(a.surface==='floor')setDcShow(null);}
  else setDiagramOn(false); // the topology map, not the logical print layout, has a site/device camera
  siteFit.current=a.surface==='2d-map'?{ids:a.ids,siteId:a.siteId,view:a.page==='datacenter'?'dc':'network',until:Date.now()+8000,instant:true}:null;
  setWorldArrival(a);setWorldPlace(a);onNavigate?.(a.page);
 }
 /** pan the map just enough to bring a device back into view (the camera keeps its zoom) */
 function keepOnMap(id:string){const r=document.querySelector(`svg.builder-diagram [data-device="${CSS.escape(id)}"] > [role=button]`)?.getBoundingClientRect(),m=mapStage.current?.getBoundingClientRect(),c=camRef.current;if(!r||!m||!r.width)return;
  const k=Math.min(m.width/(BASE_W/c.zoom),m.height/(BASE_H/c.zoom)),pad=28,off=(a:number,b:number,lo:number,hi:number)=>b-a>hi-lo-2*pad?(a+b-lo-hi)/2:b>hi-pad?b-hi+pad:a<lo+pad?a-lo-pad:0,dx=off(r.left,r.right,m.left,m.right),dy=off(r.top,r.bottom,m.top,m.bottom);
  if(Math.abs(dx)>1||Math.abs(dy)>1)glideCamera({zoom:c.zoom,x:Math.round(c.x+dx/k),y:Math.round(c.y+dy/k)});}
 function zoomToDevice(id:string){
  if(diagramShownRef.current){cameraApi.current?.focus(id);return;}
  const dv=at(board,id);if(!dv)return;const [cx,cy]=nodeCoords(dv),ps=panelSpec(dv);
  // Fit the panel into the part of the map not covered by the equipment library.
  const libW=56,base=Math.min(mapSize.w/BASE_W,mapSize.h/BASE_H);
  const z=Math.max(.16,Math.min(4,Math.min(.86*(mapSize.w-libW)/(ps.w*base),.46*mapSize.h/(ps.h*base))));
  const k=z*base,camCx=cx-(libW/2)/k;
  if(!show2D){if(view==='network')setNet3d(false);else setThree(false);}
  glideCamera({zoom:Number(z.toFixed(3)),x:Math.round(camCx-(BASE_W/z)/2),y:Math.round(cy-(BASE_H/z)/2)});note(`Zoomed to ${dv.name}. Port numbers and LEDs appear as you zoom in; press 0 to fit the map.`);
 }
 keysRef.current={rotate:()=>{const id=focus&&'id' in focus?focus.id:pick;if(!id||!at(board,id))return false;rotateDevice(id);return true;},undo,redo,osi:()=>setOsiOpen(o=>o?null:{}),exportPack:()=>setExportOpen(true),health:()=>{setAssistTab('health');setPlannerOpen(true);},planner:()=>{setAssistTab(undefined);setPlannerOpen(o=>!o);},open:()=>fileRef.current?.click(),save:()=>setProjectsOpen(true),traffic:()=>setTrafficOpen(o=>!o),guide:()=>{if(guideOpen)setGuideOpen(false);else openExercisePanel();},mode:chooseTool,zoom:()=>{const id=focusDevice?.id??pick;if(id)zoomToDevice(id);else note('Select a device first, then press F to zoom to it.');},fit:fitMap};
 const kScale=Math.min(mapSize.w/vw,mapSize.h/vh);
 // v36: detail tiers with hysteresis (a zoom that hovers at a threshold does not flip every device), and a ~9 % scale bucket
 // for counter-scaled labels — the device cache misses only when a tier or bucket really changes
 const lodRef=useRef<number|undefined>(undefined),lod=zoomTier(kScale,lodRef.current,[1.15,2.4]);lodRef.current=lod;
 const kq=scaleBucket(kScale);
 // v37 UX-14: phones let device names grow further when the map is zoomed out, so they stay ≥ ~11 px
 const lblCap=mapSize.w>0&&mapSize.w<=600?3.6:2.7;
 const mapS=kScale>1.5?1.5/kScale:kScale<.95?Math.min(lblCap,1/kScale):1;
 /* Packet Tracer parity: a link light at each cable end (green forwarding, amber held by STP, red no link). A separate
    uncached layer, because STP or a shutdown elsewhere changes a light without changing this cable or its two devices. */
 const stpRows=useMemo(()=>{try{return rt.stp(board).ports;}catch{return [];}},[board,rt]);
 /* link state per cable from the real board (memoised); positions come from the drawn board, so lights follow a device drag */
 const linkStates=useMemo(()=>{const m=new Map<string,{up:boolean;why:string}>();if(view!=='network'||board.cables.length>1500)return m;
  for(const c of board.cables){try{const ld=linkDetail(board,c);m.set(c.id,{up:ld.up,why:ld.reason??''});}catch{/* unknown link: no light */}}return m;},[board,view]);
 /* while devices are being moved their cables are re-routed live (direct DOM): their lights are left out until the drop and come back at the new place */
 const movingIds=dragId?new Set([dragId,...multi]):null;
 const lightLayer=(mb:Board)=>view==='network'&&show2D&&linkStates.size?<g className="end-lights" aria-hidden="true" pointerEvents="none">{mb.cables.map(c=>{
  const da=at(mb,c.a.device),db=at(mb,c.b.device),st=linkStates.get(c.id);if(!da||!db||!st)return null;
  if(movingIds&&[da,db].some(d=>movingIds.has(d.id)||movingIds.has(stackRoot(mb,d).id)))return null; /* console / power cords live in board.serviceCables, never here */
  const [x1,y1]=portCoords(da,c.a.port),[x2,y2]=portCoords(db,c.b.port),rp=routePts.get(c.id);
  return [[da,c.a.port,x1,y1,rp&&rp.length>=2?rp[1]:[x2,y2]],[db,c.b.port,x2,y2,rp&&rp.length>=2?rp[rp.length-2]:[x1,y1]]].map(([d,port,x,y,nx],k)=>{
   const dv=d as Device,p=port as string,n=nx as [number,number],l=endLight({device:dv.id,port:p,name:`${dv.name} ${portDisplayName(dv,p)}`,adminDown:dv.disabled.includes(p),passive:dv.kind==='patch'},st.up,st.why,stpRows);if(!l)return null;
   /* the cable leaves the jack straight out (its boot), so the light goes where that line crosses the device's edge */
   const vy=Math.abs(n[1]-(y as number))>2,sx=vy?0:Math.sign(n[0]-(x as number))||1,sy=vy?Math.sign(n[1]-(y as number)):0,[cx0,cy0]=nodeCoords(dv),ps=panelSpec(dv);
   const lx=sx?(sx>0?cx0+ps.w/2:cx0-ps.w/2)+sx*8*mapS:(x as number),ly=sy?(sy>0?cy0+ps.h/2:cy0-ps.h/2)+sy*8*mapS:(y as number);
   return <circle key={c.id+k} className={`end-light ${l.colour}`} data-light={l.colour} data-light-cable={c.id} data-end={`${dv.id}:${p}`} data-why={l.why} r={4*mapS} cx={lx} cy={ly}/>;});})}</g>:null;
 const siteSig=board.sites?.length?`${board.sites.map(x=>`${x.id}:${x.name}:${x.color??''}:${x.kind}`).join('|')}#${board.devices.map(d=>`${d.id}:${d.name}@${Math.round(d.x)},${Math.round(d.y)}:${d.site??''}:${d.kind}:${d.stackOn??''}`).join(';')}`:'';
 const [dragSiteId,setDragSiteId]=useState('');
 const siteFramesRef=useRef<SiteFrameGeom[]>([]);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 const siteFrames=useMemo(()=>{const f=siteSig?computeSiteFrames(board,v=>{const [x,y]=nodeCoords(v),ps=panelSpec(v),[kx,ky]=devScale2(v);return [x-ps.w*kx/2,y-ps.h*ky/2,x+ps.w*kx/2,y+ps.h*ky/2];},mapS,worldReturnNow?.siteId):[];siteFramesRef.current=f;return f;},[siteSig,mapS,worldReturnNow?.siteId]);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 const siteFramesEl=useMemo(()=>siteFrames.length?<SiteFrames board={board} box={v=>{const [x,y]=nodeCoords(v),ps=panelSpec(v),[kx,ky]=devScale2(v);return [x-ps.w*kx/2,y-ps.h*ky/2,x+ps.w*kx/2,y+ps.h*ky/2];}} scale={mapS} frames={siteFrames} dropTargetSiteId={dragSiteId||undefined}/>:null,[siteFrames,dragSiteId,mapS]);
 useLayoutEffect(()=>{const sv=diagram.current,v=mapS.toFixed(4);if(sv&&sv.style.getPropertyValue('--map-s')!==v)sv.style.setProperty('--map-s',v);});
 // Rack elevation LOD: at low zoom, runs of ≥3 identical units get one bold group label instead of per-unit labels.
 // Group only while one rack unit is under ~22 screen pixels; closer in, every unit gets its own label.
 const dcRuns=view==='dc'?rackRuns(board).filter(r=>{const rk=board.racks.find(x=>x.id===r.rack);return rk?rackUnitH(rk.standard)*kScale<22:false;}):[],dcGrouped=new Set(dcRuns.flatMap(r=>r.devices));
 const hovered=hoverDev||hover3d?.id||'';
 const guideCtx=focus?{device:focusDevice?.id,port:focus.kind==='port'?focus.port:undefined}:hovered?{device:hovered}:{};
 const guideView:GuideView=view==='dc'?(dcSide==='rear'?'dc-rear':'dc'):'builder';
 /* v48 QA P1-1: the live suggestion costs ~0.5 s per board revision on a 2000-device world. Memoised on what it reads; on a big
    board it is computed when the browser is idle after an edit (the edit paints first), on a small one synchronously as before */
 const sugExercise=Boolean(exState&&guideOpen),sugBig=board.devices.length>400;
 const sugSync=useMemo(()=>sugBig?null:liveSuggestion(board,{...guideCtx,view:guideView,exercise:sugExercise}),[sugBig,board,guideCtx.device,guideCtx.port,guideView,sugExercise]); // eslint-disable-line react-hooks/exhaustive-deps
 const [sugIdle,setSugIdle]=useState<ReturnType<typeof liveSuggestion>|null>(null);
 useEffect(()=>{if(!sugBig)return;const ric=(window as Window&{requestIdleCallback?:(f:()=>void,o?:{timeout:number})=>number}).requestIdleCallback,cic=(window as Window&{cancelIdleCallback?:(h:number)=>void}).cancelIdleCallback;
  const run=()=>startTransition(()=>setSugIdle(liveSuggestion(board,{...guideCtx,view:guideView,exercise:sugExercise})));const useRic=typeof ric==="function"&&typeof cic==="function";const h=useRic?ric!(run,{timeout:1500}):window.setTimeout(run,200);return ()=>{if(useRic)cic!(h);else window.clearTimeout(h);};},[sugBig,board,guideCtx.device,guideCtx.port,guideView,sugExercise]); // eslint-disable-line react-hooks/exhaustive-deps
 const suggestion=sugSync??sugIdle??liveSuggestion(blankBoardRef.current,{view:guideView});
 const quiet=Boolean(dragId||dcDrag||wireDrag||marquee||ghost||cableGhost||panning||routeHover);
 // Any drag clears hover cards at once (a lingering device card must never cover the rack you are dropping into).
 useEffect(()=>{if(quiet){dismissHoverNow();setHoverDev('');}},[quiet,dismissHoverNow]);
 // v32 perf: health + next-step analysis runs in idle slices (≤10 ms each) and restarts only when the board's logic
 // changes (positions never invalidate it); partial results show as they arrive with a "checking…" state.
 const [analysis,setAnalysis]=useState<{advice:Advice[];errors:number;checking:boolean}>({advice:[],errors:0,checking:false});
 useEffect(()=>{const b=latestBoard.current;if(!b.devices.length){setAnalysis({advice:[],errors:0,checking:false});return;}
  setAnalysis(a=>a.checking?a:{...a,checking:true});
  let alive=true;const show=(snap:AnalysisSnapshot)=>{if(alive&&(snap.done||snap.advice))whenSettled(()=>setAnalysis({advice:snap.advice??[],errors:(snap.diagnosis?.findings??snap.findings).filter(f=>f.severity==='error').length,checking:!snap.done}));};
  engineJob(()=>engine.analyze({limit:80},show),()=>latestBoard.current).then(r=>{if(!alive)return;if(r)show({...r.value,done:true});else setAnalysis(a=>({...a,checking:false}));}).catch(()=>{if(alive)setAnalysis({advice:[],errors:0,checking:false});});
  return()=>{alive=false;};},[logicVersion,rt,engine,engineJob]);
 // per-port states for every faceplate, once per logic revision (and per traffic run): unchanged devices keep identity
 const [portStates,setPortStates]=useState<Record<string,DevicePortStates>>({});
 useEffect(()=>{let alive=true;const fl=trafficOn&&liveFlows.length?liveFlows:undefined;
  engineJob(()=>engine.portStates(fl?{flows:fl}:{}),()=>latestBoard.current).then(r=>{if(alive&&r)whenSettled(()=>setPortStates(r.value.devices));}).catch(()=>{/* faceplates fall back to direct telemetry */});
  return()=>{alive=false;};},[logicVersion,trafficOn,liveFlows,engine,engineJob]);
 const allAdvice=analysis.advice;
 const adviceByDevice=useMemo(()=>{const m=new Map<string,number>();for(const a of allAdvice)if((a.kind==='fix'||a.kind==='setup')&&a.priority>=60)m.set(a.target.device,(m.get(a.target.device)??0)+1);return m;},[allAdvice]);
 // While a cable is held, pulse the far-end port the advisor recommends for it.
 const recFar=useMemo<Endpoint|null>(()=>{const s=pendingCable?.from??(autoCable||null);if(!s)return null;for(const a of allAdvice){const l=(a as Advice&{link?:{a:Endpoint;b:Endpoint}}).link;if(!l)continue;if(l.a.device===s.device)return l.b;if(l.b.device===s.device)return l.a;}return null;},[pendingCable,autoCable,allAdvice]);
 const [capacity,setCapacity]=useState<CapacityReport|null>(null);
 useEffect(()=>{if(!latestBoard.current.devices.length){setCapacity(null);return;}let alive=true;
  engineJob(()=>engine.capacity(),()=>latestBoard.current).then(r=>{if(alive)whenSettled(()=>setCapacity(r?r.value:null));}).catch(()=>{if(alive)setCapacity(null);});
  return()=>{alive=false;};},[logicVersion,engine,engineJob]); /* v32: positions never change capacity */
 const healthCount=analysis.errors;
 const quietTips=quiet||tipsHidden||Boolean(ctx);
 let hoverSummary2d=null,hoverSummary3d=null;
 // Drag & drop helpers (render-time, cheap): carried connector position, incompatible-port reason, link FX inputs.
 const heldType:CableType|undefined=pendingCable?.type;
 const carryAt=(()=>{if(!show2D)return null;if(pendingCable?.from&&cablePt){const [x,y]=toScreen(cablePt.x,cablePt.y);return {x,y,type:pendingCable.type,snapped:Boolean(magSnap),snapLabel:magSnap?endpointLabel(board,magSnap.endpoint):undefined};}if(wireDrag){const f=at(board,wireDrag.from.device);if(!f)return null;const [x,y]=toScreen(wireDrag.x,wireDrag.y);return {x,y,type:wireDrag.type??wireType(f,wireDrag.from.port),snapped:Boolean(wireDrag.snapped),snapLabel:magSnap?endpointLabel(board,magSnap.endpoint):undefined};}return null;})();
 const freeCarry=(()=>{if(!show2D)return null;if(cableGhost)return cableGhost;if(pendingCable&&!pendingCable.from&&cablePt){const [x,y]=toScreen(cablePt.x,cablePt.y);return {type:pendingCable.type,x,y,snapped:Boolean(magSnap),snapLabel:magSnap?endpointLabel(board,magSnap.endpoint):undefined};}return null;})();
 let whyTag=null;
 if(show2D&&hoverPort&&(heldType||wireDrag)){const hd=at(board,hoverPort.device);if(hd&&ports(hd).includes(hoverPort.port)){
  let why='',ok=false;
  if(heldType){if(pendingCable?.from&&pendingCable.from.device===hd.id)why='Same device: a cable needs a far end on another device.';else{const acc=acceptsCable(board,hoverPort,heldType);ok=acc.ok;why=acc.ok?`Fits: ${endpointConnectorText(hd,hoverPort.port)}${seatsText(acc.optic)}`:acc.reason;}}
  else if(wireDrag){const src=wireDrag.from;if(src.device===hd.id)why='Same device: pick a port on another device.';else if(cableAt(board,hoverPort))why='Already cabled — unplug it first.';else{const ts=cableTypesForPair(board,src,hoverPort);ok=ts.length>0;why=ok?`Fits: ${CABLE_TYPES[ts[0]].label}`:(cableTypeProblem(board,src,hoverPort,wireType(at(board,src.device)!,src.port))||'No cable type joins these two connectors.');}}
  if(why){const [px,py]=toScreen(...portCoords(hd,hoverPort.port));whyTag=<div className={`dnd-why${ok?' ok':' bad'}`} role="tooltip" style={{left:px,top:py+14}}>{why}</div>;}
 }}
 if(show2D&&portFlash){const fd=at(board,portFlash.e.device);if(fd&&ports(fd).includes(portFlash.e.port)){const [px,py]=toScreen(...portCoords(fd,portFlash.e.port));whyTag=<>{whyTag}<div key={portFlash.n} className="dnd-why bad flash" role="alert" style={{left:px,top:py+14}}>{`Can't plug in here: ${portFlash.why}`}</div><div key={'r'+portFlash.n} className="dnd-port-flash" style={{left:px,top:py}} aria-hidden="true"/></>;}}
 const fxNow=Date.now();
 const linkFxItems:LinkFxItem[]=show2D?board.cables.filter(c=>c.createdAt&&fxNow-c.createdAt<negotiationMs(c.type??(c.media==='copper'?'cat6-ethernet':'om4-lc-lc'))+LINK_FX_WINDOW_MS).slice(0,8).flatMap(c=>{const da=at(board,c.a.device),db=at(board,c.b.device);if(!da||!db)return [];const ld=linkStateOf(board,c.id)??linkDetail(board,c); /* cached per topology revision (~1 ms) */return [{id:c.id,type:c.type??(c.media==='copper'?'cat6-ethernet':'om4-lc-lc'),createdAt:c.createdAt!,up:ld.up,reason:ld.reason,ends:[portCoords(da,c.a.port),portCoords(db,c.b.port)]}];}):[];
 const unplugItems:UnplugItem[]=show2D?unplugged.current.filter(u=>fxNow-u.t<700).flatMap(({c,t})=>{const da=at(board,c.a.device),db=at(board,c.b.device);if(!da||!db||!ports(da).includes(c.a.port)||!ports(db).includes(c.b.port))return [];return [{id:c.id+':'+t,t,ends:[portCoords(da,c.a.port),portCoords(db,c.b.port)],color:c.type?cableMech(c.type).color:'#64748b'}];}):[];
 const carry3d=(!show2D||chassisOpen)&&pendingCable?<Carry3D key={pendingCable.type} type={pendingCable.type} fromLabel={pendingCable.from?endpointLabel(board,pendingCable.from):undefined} why={why3d} onCancel={()=>{setPendingCable(null);setCablePt(null);setWhy3d('');note('Cable put back in the tray.');}}/>
  :(!show2D||chassisOpen)&&focus?.kind==='port'&&!cableAt(board,focus)&&(()=>{const e={device:focus.device,port:focus.port},ts=cablesForPort(board,e);return ts.length?<div className="dnd-carry3d-card start"><b>{endpointLabel(board,e)}</b><span>Carry a cable from this port, then click the far end in 3D.</span><div className="row">{ts.slice(0,4).map(t=><button key={t} type="button" onClick={()=>{setPendingCable({type:t,from:e});setWhy3d('');coachForCable(t);note(`${CABLE_TYPES[t].label} plugged into ${endpointLabel(board,e)}. Click the far-end port in 3D.`);}}>{CABLE_TYPES[t].label}</button>)}</div></div>:null;})();
 const benchEl=swapJob?<SwapBench key={swapJob.id} onCleanResult={d=>{dirtyLeft.current=d;}} job={swapJob} onPose={benchPose} drag3d={drag3d} onCommit={()=>(swapRef.current??swapJob).commit()} onDone={benchDone} onCancel={()=>{benchDone();note('Swap cancelled — nothing changed.');}} onSkipClean={()=>note('Skipped fiber inspection: a dirty ferrule is the most common cause of high-loss or flapping links.')}/>:null;
 // Walkthrough: the learn agent's step targets/checks (resolveStepTarget, checkStep) first; the built-in table fills gaps.
 const walkProc=walk?procedureById(walk.procId):undefined,walkDev=walk?.deviceId?at(board,walk.deviceId):undefined;
 const walkCtx={board,device:walkDev},walkBuiltin=walk?WALK_BUILTIN[walk.procId]?.[walk.i]:undefined;
 const walkTarget:(WalkTarget&{cableId?:string;label?:string})|undefined=walk?(()=>{let t:ReturnType<typeof resolveStepTarget>=null;try{t=resolveStepTarget(board,walk.procId,walk.i,walk.deviceId);}catch{t=null;}
  if(t)return {...t,kind:t.kind==='optic'?'port':t.kind==='cable'?'port':t.kind,menu:t.menu?[t.menu]:undefined,tab:t.kind==='tab'?t.menu:undefined,cableId:t.cableId,label:t.label} as WalkTarget&{cableId?:string;label?:string};
  return resolveTarget(walkBuiltin,walkCtx);})():undefined;
 const walkCheck=walk?(()=>{try{const r=checkStep(walk.procId,walk.i,{board,device:walkDev});if(r)return r.ok;}catch{/* not observable */}return walkBuiltin?.done?walkBuiltin.done(walkCtx):null;})():null;
 const walkDone=walkCheck===true,walkCanCheck=walkCheck!==null;
 const walkTargetText=walkTarget?(walkTarget.label||(walkTarget.kind==='port'&&walkDev?`${walkDev.name} ${realPortName(walkDev,String(walkTarget.slot))}`:walkTarget.kind==='psu'?`${walkDev?.name??''} PSU ${walkTarget.slot}`:walkTarget.kind==='fan'?`${walkDev?.name??''} fan ${walkTarget.slot}`:walkTarget.kind==='rack-u'?`${board.racks.find(r=>r.id===walkTarget.rack)?.name??'rack'} U${walkTarget.u}`:walkTarget.kind==='menu'?(walkTarget.menu??[]).join(' → '):walkTarget.tab?`${walkTarget.tab} tab`:'')):undefined;
 function walkShow(){const t=walkTarget;if(!t)return;if(t.deviceId&&at(board,t.deviceId)){select(t.deviceId);if(t.kind==='port')zoomToDevice(t.deviceId);if(t.kind==='psu'||t.kind==='fan'){setFocus({kind:'device',id:t.deviceId});window.setTimeout(()=>document.querySelectorAll('details').forEach(d=>{if(/Anatomy/.test(d.querySelector('summary')?.textContent??''))(d as HTMLDetailsElement).open=true;}),60);}}
  if(t.kind==='rack-u'&&view!=='dc')location.hash='datacenter';}
 let portTip=null;
 if(show2D&&hoverPort&&!quietTips&&!pendingCable&&!wireDrag&&!heldOptic&&!cableGhost){const hd=at(board,hoverPort.device);if(hd&&ports(hd).includes(hoverPort.port)){const [px,py]=toScreen(...portCoords(hd,hoverPort.port));const tbDev=focusDevice??(pick?at(board,pick):undefined),below=py<240||Boolean(tbDev&&tbDev.id===hd.id&&view==='network');portTip=<PortTip board={board} device={hd} port={hoverPort.port} below={below} x={Math.max(150,Math.min(mapSize.w-150,px))} y={below?py+16:py-14} rt={rt} anchor={(()=>{const [hx,hy]=toScreen(...nodeCoords(hd)),k=Math.min(mapSize.w/vw,mapSize.h/vh),ps=panelSpec(hd),w=ps.w*k,h=ps.h*k;return {x:hx-w/2,y:hy-h/2-18,w,h:h+22};})()} target={{x:px,y:py}} bounds={{w:mapSize.w,h:mapSize.h}}/>; /* v40 PortCard: smart placement never covers the port */}}
 if(show2D&&hoverDev&&!hoverPort&&!quietTips&&!pendingCable&&!(focusDevice?.id===hoverDev)){const hd=at(board,hoverDev);if(hd){const [hx,hy]=toScreen(...nodeCoords(hd)),k=Math.min(mapSize.w/vw,mapSize.h/vh),top=hy-panelSpec(hd).h/2*k-22;hoverSummary2d=<DeviceSummary view={guideView} advice={allAdvice.find(a=>a.target.device===hd.id&&(a.kind==='fix'||a.kind==='setup')&&a.priority>=60)?.title} board={board} device={hd} x={hx} y={top<150?hy+panelSpec(hd).h/2*k+14:top} below={top<150}/>;}}
 if(!show2D&&hover3d&&!quietTips&&!(focusDevice?.id===hover3d.id)){const hd=at(board,hover3d.id);if(hd){const below=hover3d.topEdge<150;hoverSummary3d=<DeviceSummary view={guideView} board={board} device={hd} x={hover3d.x} y={below?hover3d.bottomEdge+12:hover3d.topEdge-10} below={below}/>;}}
 const ensureNetView=(labId?:string)=>{if(viewProp==='dc'&&labId&&['clos','gb300-pod','wan-optical-ha'].includes(labId))return;if(viewProp!=='network'||career)onNavigate?.('network');};
 const paletteItems:PaletteItem[]=paletteOpen?[
  /* v46 + v65: shared global catalog + live board items — Actions & Go to & Devices first so Board & Actions never clips behind VLAN/interface rows */
  {id:'a-check',group:'Actions',label:'Check my setup — what fails and how to fix it',hint:altKey('C'),run:()=>{ensureNetView();openCheck();}},
  {id:'a-calm',group:'Actions',label:calm?'Turn calm mode off (show all controls)':'Turn calm mode on (show less)',run:()=>setCalm(!calm)},
  {id:'w-new',group:'Go to',label:'New project… (Project Studio)',run:()=>{dismissToolboxes('project');newProject();onNavigate?.('studio');}},
  {id:'v-2d',group:'Go to',label:'2D map',hint:'view',run:()=>{ensureNetView();withViewTransition(()=>{setNet3d(false);setDiagramOn(false);},{kind:'view'});}},{id:'v-dg',group:'Go to',label:'Diagram (logical)',hint:'view',run:()=>{ensureNetView();withViewTransition(()=>{setNet3d(false);setDiagramOn(true);},{kind:'view'});}},{id:'v-3d',group:'Go to',label:'3D bench',hint:'view',run:()=>{ensureNetView();withViewTransition(()=>{setNet3d(true);},{kind:'view'});}},
  ...globalLearningPaletteItems({
   openExercise:id=>{const ex=findEx(id);if(ex){ensureNetView();startExercise(ex);}},
   openDayOne:(lessonId,title)=>{ensureNetView();openLadderItem({id:`dayone:${lessonId}`,kind:'dayone',ref:lessonId,title});},
   openLab:labId=>{ensureNetView(labId);loadLab(labId);},
   openProtocolLab:scenario=>{ensureNetView();setLearnHost('protolab',scenario);},
   openHowTo:scenarioId=>{ensureNetView();startHowTo(scenarioId as ScenarioId);},
   openMission:(missionId,title)=>{ensureNetView();startMission(missionId,title);},
   openAcademy:ticketId=>{ensureNetView();setLearnHost('academy',ticketId);},
   openDrill:deck=>{ensureNetView();setLearnHost('drills',deck);},
   openHandbook:card=>{ensureNetView();setHbCard(card);setLearnHost('handbook');},
   openExams:tid=>{if(tid)requestExamTrack(tid);onNavigate?.('exams');},
   openLearnPath:()=>{ensureNetView();setLearnHost('path');},
   openCoach:(tab,q)=>{ensureNetView();setLearnHost('coach',tab??'ask',q);},
   goWorkspace:to=>{if(to==='career'){setCareerOpen(true);onNavigate?.('career');}else onNavigate?.(to==='guided'?'exercises':to);},
   openProjects:()=>setProjectsOpen(true),
   openStart:()=>window.dispatchEvent(new CustomEvent('atlas:open-start')),
   openLiveOps:tab=>{ensureNetView();setLiveImportTab(tab??'cli');},
  }),
  ...((()=>{const pd=pick?at(board,pick):undefined;if(!pd||noNetCfg(pd))return [];let qs:{label:string;cmd:string}[]=[];try{qs=quickCommands(cliFlavorOf(pd),pd);}catch{qs=[];}return qs.map(q=>({id:`q-${pd.id}-${q.label}`,group:`CLI on ${pd.name}`,label:`${q.label} — ${q.cmd}`,hint:'runs on the live board',run:()=>runCommands({device:pd.id,lines:[q.cmd]})}));})()),
  ...PLACES.map(p=>({id:`place-${p.id}`,group:'Actions',label:p.title,hint:p.blurb,run:()=>openPlace(p.id)})),{id:'a-many',group:'Actions',label:'Add many devices at once',hint:'cabled, in a VLAN, with addresses',run:()=>setBulkFor({})},{id:'a-ask',group:'Actions',label:'Ask: can this device reach that one?',hint:'yes or no, and the rule that stopped it',run:()=>setAskOpen(true)},
  {id:'a-look',group:'Actions',label:isDark()?'Light mode':'Dark mode',hint:'appearance',run:()=>setTheme(isDark()?'light':'dark')},
  {id:'a-tidy',group:'Actions',label:'Tidy layout',hint:'arrange by role',run:()=>tidyLayout()},
  {id:'a-fit',group:'Actions',label:'Fit map',hint:altKey('0'),run:fitMap},
  {id:'a-view',group:'Actions',label:show2D?(view==='network'?'Switch to 3D bench':'Switch to 3D racks'):'Switch to 2D',run:()=>withViewTransition(()=>{if(view==='network')setNet3d(!net3d);else setThree(!three);},{kind:'view'})},
  {id:'a-tools',group:'Actions',label:tools?'Hide tools':'Show tools',run:()=>setTools(!tools)},
  {id:'a-help',group:'Actions',label:'Keyboard shortcuts',hint:'?',run:()=>setHelpOpen(true)},
  {id:'a-sim',group:'Actions',label:simMode==='simulation'?'Switch to Realtime':'Switch to Simulation',run:()=>switchSim(simMode==='simulation'?'realtime':'simulation')},
  {id:'a-pdu',group:'Actions',label:'Send test ping',hint:altKey('P'),run:()=>chooseTool('pdu')},
  {id:'a-ex',group:'Actions',label:'Guided exercises',hint:altKey('G'),run:()=>{ensureNetView();openExercisePanel();}},
  {id:'a-tr',group:'Actions',label:'Traffic generator',hint:altKey('T'),run:()=>setTrafficOpen(true)},
  {id:'a-pl',group:'Actions',label:'Assistant: plan a network',hint:altKey('L'),run:()=>{setAssistTab('plan');setPlannerOpen(true);}},{id:'a-osi',group:'Actions',label:'OSI layers',hint:altKey('O'),run:()=>setOsiOpen({})},...(lastGuide&&!buildGuide?[{id:'a-guide',group:'Actions',label:`Reopen build guide — ${lastGuide.title}`,run:()=>setGuide(lastGuide)}]:[]),{id:'a-fail',group:'Actions',label:'Failure lab — inject a real fault (dirty fiber, MTU black hole, loop…)',run:()=>setFailOpen(true)},{id:'a-ai',group:'Actions',label:'AI job simulator — all-reduce over the GPU fabric',run:()=>setAiOpen(true)},{id:'a-path',group:'Actions',label:'Trace path to the internet (lengths, reach, budgets)',run:()=>setPathFrom(sel?.id??'')},{id:'a-exp',group:'Actions',label:'Project details & export',hint:'Ctrl E',run:()=>setExportOpen(true)},{id:'a-hc',group:'Actions',label:'Assistant: health check',hint:altKey('K'),run:()=>{setAssistTab('health');setPlannerOpen(true);}},
  ...(view==='dc'?[{id:'a-rack',group:'Actions',label:'Add a 19-inch rack',run:()=>quickRack()},{id:'a-orv3',group:'Actions',label:'Add an Open Rack V3',run:()=>quickRack('orv3')},{id:'a-auto',group:'Actions',label:'Auto-rack staged gear',run:autoRack}]:[]),
  ...board.devices.flatMap(v=>[{id:'d-'+v.id,group:'Devices',label:v.name,hint:deviceModelLabel(v),run:()=>{setFocus({kind:'device',id:v.id});setLiveOpen(false);focusDeviceWithBeacon(v.id);}},
   {id:'cf-'+v.id,group:'Devices',label:`Configure · ${v.name}`,hint:'open its Configure panel',run:()=>openConfig(v.id,'config')},
   ...(noNetCfg(v)?[]:[{id:'c-'+v.id,group:'Devices',label:`CLI · ${v.name}`,hint:'open console',run:()=>openCLI(v.id)}])]),
  ...board.devices.flatMap(dv=>[...Object.entries(dv.net?.vlans??{}).map(([v,nm])=>({id:`v-${dv.id}-${v}`,group:'Configuration',label:`VLAN ${v} ${nm} · ${dv.name}`,hint:'VLAN database',run:()=>{select(dv.id);setFocus({kind:'device',id:dv.id});setInspTab('config');}})),...Object.entries(dv.net?.ifaces??{}).filter(([,c])=>c.description||c.ip).map(([p,c])=>({id:`i-${dv.id}-${p}`,group:'Configuration',label:`${realPortName(dv,p)} ${c.description??''} ${c.ip??''} · ${dv.name}`,hint:'interface',run:()=>{select(dv.id);setFocus({kind:'port',device:dv.id,port:p});setInspTab('config');}}))]).slice(0,400),
  ...board.devices.flatMap(v=>ports(v).map(pt=>({id:`p-${v.id}-${pt}`,group:'Ports',label:`${v.name} · ${realPortName(v,pt)}`,hint:[pt,jackFor(v,pt)?.label].filter(x=>x&&x!==realPortName(v,pt)).join(' · '),run:()=>{inspectPort({device:v.id,port:pt});zoomToDevice(v.id);}}))),
  ...trayItems.map(t=>({id:'k-'+t.type,group:'Cables',label:`Hold ${t.label}`,hint:t.sub,run:()=>{setPendingCable({type:t.type,from:null});setCablePt(null);note(`Holding ${t.label}: click a highlighted port.`);}})),
  ...libraryGroups.flatMap(g=>g.kinds.flatMap(k=>libraryItems(k))).map(it=>({id:'m-'+it.model,group:'Add equipment',label:`Add ${it.brand} ${it.label}`,hint:it.sub,run:()=>addDevice(it.kind,undefined,it.model)})),
 ]:[];
 const sel=focusDevice??(pick?at(board,pick):undefined);
 const hasIp=(id:string)=>Boolean(targetIp(id));
 const isHostDev=(v:Device)=>isHost(v);
 const toolItems:MenuItem[]=([['select','Select / move','V'],['pan','Pan','H'],['inspect','Inspect tables','I'],['delete','Delete tool','D'],['note','Place note','N'],['pdu','Send test ping','P']] as [ToolMode,string,string][]).map(([m,l,k])=>({label:l,shortcut:altKey(k),checked:toolMode===m,run:()=>chooseTool(m)}));
 const editModeItems:MenuItem[]=([['select','Select / move','V'],['pan','Pan','H'],['delete','Delete tool','D']] as [ToolMode,string,string][]).map(([m,l,k])=>({label:l,shortcut:altKey(k),checked:toolMode===m,run:()=>chooseTool(m)}));
 const addItems:MenuItem[]=TRAY_CATEGORIES.map(c=>({label:c.label,children:libraryGroups.flatMap(g=>g.kinds).flatMap(k=>libraryItems(k)).filter(c.match).map(it=>({label:`${it.brand} ${it.label}`,run:()=>{const p=ctx?.kind==='canvas'?ctx.pt:undefined;addDevice(it.kind,diagramShown?undefined:p,it.model,diagramShown?p:undefined);}}))})).filter(c=>c.children.length>0);
 const cableItems:MenuItem[]=[{label:'Automatic (picks the right cable)',checked:autoCable!==undefined,run:()=>{setPendingCable(null);setAutoCable(autoCable===undefined?null:undefined);}},...trayItems.map(it=>({label:it.label,checked:pendingCable?.type===it.type,run:()=>{setAutoCable(undefined);setPendingCable({type:it.type,from:null});setCablePt(null);note(`Holding ${it.label}: click a highlighted port, then the far-end port.`);}}))];
 const labItems:MenuItem[]=[...LAB_PRESETS.filter(l=>!l.place).map(l=>({label:l.label,run:()=>loadLab(l.id)}) as MenuItem),'-',
  // v31: the starter labs were only reachable inside the (now closed-by-default) tools panel — every function is in the top menu
  {label:'Sample: laptop + server',run:()=>loadSample(starter(),'Sample loaded. The laptop and rack server share a switch.')},
  {label:'VLAN trunk challenge',run:()=>loadSample(trunkStarter(),'Loaded a two-switch trunk lab with a fault. Check the path from the workstation to the server.')},
  {label:'Optics & PSU lab',run:()=>loadSample(opticsStarter(),'Loaded two racked switches with an optical mismatch and unseated PSU. Inspect in 3D or Path check.')},
  {label:'Stacked lab & rack',run:()=>loadSample(stackStarter(),'Loaded a 3-switch stack and 2-server stack across Network Builder and Data Center.')}];
 const menus:Menu[]=[
  // v34 IA (§3): File · Edit · View · Insert · Simulate · Analyse · Labs · Learn — each action lives in exactly one menu
  {label:'File',items:[{label:'New workspace',run:()=>{setProjectId(undefined);setProjectName('My Network');setProjectNotes('');replace(blank(),'New empty workspace. Ctrl+Z brings back the previous one.','new');}},{label:'New project… (Project Studio)',run:()=>{dismissToolboxes('project');newProject();onNavigate?.('studio');}},'-',
   {label:'Save & recent projects…',shortcut:'Ctrl S',run:()=>setProjectsOpen(true)},
   {label:'Save to file (.atlas.json)',run:exportBoard},
   {label:'Open project file (.atlas.json / .json)…',shortcut:'Ctrl O',run:()=>fileRef.current?.click()},
   {label:'Discover & map live network (Live Ops)…',run:()=>setLiveImportTab('cli')},'-',
   {label:'Import',children:[{label:'Discover & map live network (CLI / Collector JSON)…',run:()=>setLiveImportTab('cli')},{label:'Atlas project / layout (.atlas.json / .json)…',run:()=>fileRef.current?.click()},...interopItems('import')]},
   {label:'Export',children:[{label:'Atlas project file (.atlas.json)',run:exportBoard},{label:'Project report (ZIP: CSV, configs, SVG)…',run:()=>setExportOpen(true)},
    ...(board.sites?.some(x=>x.kind==='datacenter')?[{label:'Data-center design package (ZIP)',run:()=>exportDesignPackage(false)},{label:'Data-center design package — open printable',run:()=>exportDesignPackage(true)}] as MenuItem[]:[]),...interopItems('export')]},
   '-',{label:'Load lab',children:labItems},{label:'Project details & export…',shortcut:'Ctrl E',run:()=>setExportOpen(true)},{label:'Report a bug / Feedback…',run:()=>setFeedbackOpen(true)},{label:'Settings…',run:()=>setSettingsOpen(true)},'-',{label:'Restore previous workspace',disabled:!undoBoard,run:undoDelete,title:'Brings back the workspace you had before the last load / clear / delete'}]},
  {label:'Edit',items:[{label:`Undo${hist.current.past.length?` ${hist.current.past[hist.current.past.length-1].label?.slice(0,40)||''}`:''}`,shortcut:'Ctrl Z',disabled:!hist.current.past.length,run:undo},{label:`Redo${hist.current.future.length?` ${hist.current.future[hist.current.future.length-1].label?.slice(0,40)||''}`:''}`,shortcut:'Ctrl Shift Z',disabled:!hist.current.future.length,run:redo},{label:'Change history…',run:()=>setHistoryOpen(true)},'-',
   ...editModeItems,'-',{label:'Duplicate selected',disabled:!sel,run:()=>sel&&duplicateDevice(sel.id)},{label:'Rotate selected',shortcut:altKey('R'),disabled:!sel,run:()=>sel&&rotateDevice(sel.id)},{label:'Delete selected',shortcut:'Del',disabled:!sel,danger:true,run:()=>sel&&removeById(sel.id)},'-',{label:'Select all',disabled:view!=='network'||board.devices.length<2,run:()=>{setMulti(board.devices.filter(v=>!v.stackOn).map(v=>v.id));note('All devices selected: use the arrange bar to align them.');}},{label:'Clear selection',run:()=>{setMulti([]);setFocus(null);}},'-',{label:'Command palette',shortcut:'Ctrl K',run:()=>setPaletteOpen(true)}]},
  {label:'View',items:[{label:'Calm mode — show less until you need it',checked:calm,run:()=>setCalm(!calm)},{label:'Highlights… (thickness, transparency, colours)',run:()=>setHlOpen(true)},{label:'Colour cables by',children:([['type','Cable type'],['vlan','VLAN'],['subnet','Subnet'],['vrf','VRF'],['speed','Speed'],['status','Link status']] as [CableColorMode,string][]).map(([m,l])=>({label:l,checked:cableMode===m,run:()=>{setCableMode(m);setLegendOpen(true);}}))},'-',{label:'Network map',checked:view==='network',run:()=>{onNavigate?onNavigate('network'):(location.hash='network');}},{label:'Data Center',checked:view==='dc',run:()=>{onNavigate?onNavigate('datacenter'):(location.hash='datacenter');}},'-',{label:view==='network'?'2D map':'Rack elevation',checked:view==='dc'?show2D&&!dcFloor:show2D&&!diagramOn,run:()=>withViewTransition(()=>{if(view==='network'){setNet3d(false);setDiagramOn(false);}else{setThree(false);setDcFloor(false);}})},
   ...(view==='network'?[{label:'Diagram (logical, printable)',checked:diagramShown,run:()=>withViewTransition(()=>{setNet3d(false);setDiagramOn(true);})} as MenuItem]:[]),{label:view==='network'?'3D bench':'3D racks',checked:view==='dc'?!show2D&&!dcFloor:!show2D,run:()=>withViewTransition(()=>{if(view==='network'){setNet3d(true);setDiagramOn(false);}else{setThree(true);setDcFloor(false);}})},...(view==='dc'?[{label:'Data hall floor plan',checked:dcFloor,run:()=>withViewTransition(()=>{setThree(false);setDcFloor(true);openDcFloor();},{kind:'view'})} as MenuItem]:[]),...(view==='dc'?[{label:'Rear view of racks',checked:dcSide==='rear',run:()=>withViewTransition(()=>setDcSide(s=>s==='front'?'rear':'front'),{kind:'view'})} as MenuItem]:[]),{label:'3D cables',children:CABLE3D_MODES.map(o=>({label:`${o.label} — ${o.hint}`,checked:cable3dView===o.mode,run:()=>setCable3dMode(o.mode)}) as MenuItem)},'-',{label:'Fit map',shortcut:altKey('0'),run:fitMap},{label:'Zoom in',run:()=>zoomMap(1.2)},{label:'Zoom out',run:()=>zoomMap(.83)},{label:'Zoom to selection',shortcut:altKey('F'),disabled:!sel,run:()=>sel&&zoomToDevice(sel.id)},{label:'Tidy layout',disabled:view!=='network'||board.devices.length<2,run:()=>tidyLayout()},'-',
   ...(desk?[{label:'Workspace',children:[
    {label:'Dock tray left',checked:ws.tray.mode==='dock'&&ws.tray.edge==='left',run:()=>setWs(l=>dockPanel(l,'tray','left'))},
    {label:'Dock tray right',checked:ws.tray.mode==='dock'&&ws.tray.edge==='right',run:()=>setWs(l=>dockPanel(l,'tray','right'))},
    {label:'Dock tray top',checked:ws.tray.mode==='dock'&&ws.tray.edge==='top',run:()=>setWs(l=>dockPanel(l,'tray','top'))},
    {label:'Dock tray bottom',checked:ws.tray.mode==='dock'&&ws.tray.edge==='bottom',run:()=>setWs(l=>dockPanel(l,'tray','bottom'))},
    {label:'Float tray',checked:ws.tray.mode==='float',run:()=>setWs(l=>floatPanel(l,'tray'))},'-',
    {label:'Tools on the left',checked:ws.rail.mode==='dock'&&ws.rail.edge==='left',run:()=>setWs(l=>dockPanel(l,'rail','left'))},
    {label:'Tools on the right',checked:ws.rail.mode==='dock'&&ws.rail.edge==='right',run:()=>setWs(l=>dockPanel(l,'rail','right'))},
    {label:'Tools along the top',checked:ws.rail.mode==='dock'&&ws.rail.edge==='top',run:()=>setWs(l=>dockPanel(l,'rail','top'))},
    {label:'Tools along the bottom',checked:ws.rail.mode==='dock'&&ws.rail.edge==='bottom',run:()=>setWs(l=>dockPanel(l,'rail','bottom'))},
    {label:'Float tools',checked:ws.rail.mode==='float',run:()=>setWs(l=>floatPanel(l,'rail'))},'-',
    {label:'Dock configure right',checked:ws.inspector.mode==='dock'&&ws.inspector.edge==='right'&&!ws.inspector.maximized,run:()=>setWs(l=>dockPanel(l,'inspector','right'))},
    {label:'Dock configure left',checked:ws.inspector.mode==='dock'&&ws.inspector.edge==='left'&&!ws.inspector.maximized,run:()=>setWs(l=>dockPanel(l,'inspector','left'))},
    {label:'Float configure',checked:ws.inspector.mode==='float'&&!ws.inspector.maximized,run:()=>{setWs(l=>floatPanel(l,'inspector'));if(!mountTools)setTools(true);}},
    {label:ws.inspector.maximized?'Restore configure':'Maximize configure',checked:Boolean(ws.inspector.maximized),run:()=>{setWs(l=>({...l,inspector:{...l.inspector,maximized:!l.inspector.maximized,collapsed:false}}));if(!mountTools)setTools(true);}},'-',
    {label:'Reset layout',run:()=>{const l=defaultLayout();setWs(()=>l);note(`Workspace layout reset: devices ${l.tray.edge==='left'?'on the left':'along the bottom'}, tools beside the map, Configure on the right.`);}},
   ]} as MenuItem]:[]),
   {label:'Workflow',children:[{label:'Workflow dock',checked:mountTools,run:()=>{setTools(!tools);dismissHoverNow();}},'-',...workflow.map(([k,l])=>({label:l,checked:mountTools&&tool===k,run:()=>setStep(k as Step)}) as MenuItem)]},{label:'Bottom dock',checked:dockShown,run:toggleDock},{label:'CLI',children:[{label:'At the bottom',checked:cliPlace==='bottom',run:()=>moveCli('bottom')},{label:'In the side panel',title:'The CLI in the Configure panel, and a second console at the bottom',checked:cliPlace==='side',run:()=>moveCli('side')},'-',{label:'Open the CLI when I click a device',checked:cliClick&&cliPlace==='bottom',disabled:cliPlace!=='bottom',run:()=>{writeCliClick(!cliClick);setCliClick(!cliClick);note(cliClick?'A click only selects a device. Its CLI button, or Enter, opens the CLI.':'A click on a device opens its CLI at the bottom.');}}]},{label:'Device tray',checked:trayOpen,run:()=>setTrayOpen(o=>!o)},{label:'Wide inspector',checked:wideDock,run:()=>setWideDock(w=>!w)},{label:'Live guide card',checked:!guideHidden,run:()=>setGuideHidden(h=>!h)},'-',{label:'Legend',checked:showLegend,run:()=>setShowLegend(s=>!s)},{label:'Device role colors',checked:roleTint,run:()=>setRoleTint(r=>!r)},{label:'3D labels',checked:labels3d,run:()=>setLabels3d(l=>!l)},{label:'3D X-ray (see optics inside)',checked:xray,run:()=>setXray(x=>!x)}]},
  {label:'Insert',items:[{label:'Device',children:addItems},{label:'Add many at once…',run:()=>setBulkFor({hub:sel?.kind==='switch'?sel.id:undefined})},{label:'Cable',children:cableItems},{label:'Automatic cable',checked:autoCable!==undefined,run:()=>{setPendingCable(null);setAutoCable(autoCable===undefined?null:undefined);}},{label:'Optics tray (drag an optic into a cage)',checked:opticsTray,run:()=>setOpticsTray(o=>!o)},'-',{label:'19-inch rack (42U)',run:()=>quickRack()},{label:'19-inch rack (48U)',run:()=>quickRack('eia19',48)},{label:'Open Rack V3',run:()=>quickRack('orv3')},{label:'1U vented rack shelf',run:()=>addDevice('patch',undefined,'shelf-1u-cantilever')},{label:'Auto-rack staged gear',disabled:!board.racks.length,run:autoRack},'-',{label:'Place note',shortcut:altKey('N'),checked:toolMode==='note',run:()=>chooseTool('note')}]},
  {label:'Simulate',items:[{label:'Realtime',checked:simMode==='realtime',run:()=>switchSim('realtime')},{label:'Simulation',checked:simMode==='simulation',run:()=>switchSim('simulation')},'-',{label:simPlaying?'Pause':'Play',disabled:simMode!=='simulation'||!simEvents.length,run:()=>setSimPlaying(p=>!p)},{label:'Step forward',disabled:simMode!=='simulation'||!simEvents.length,run:()=>{setSimPlaying(false);setSimCursor(c=>Math.min(simEvents.length-1,c+1));}},{label:'Reset playback',disabled:!simEvents.length,run:()=>{setSimPlaying(false);setSimCursor(-1);}},'-',{label:'Send test ping',shortcut:altKey('P'),checked:toolMode==='pdu',run:()=>chooseTool('pdu')},{label:'Complex PDU…',run:()=>{setComplexPdu({});}},{label:'Capture protocol hellos',run:()=>captureHellos()},{label:'Scenario',children:scenarioItems},{label:'Delete all PDUs',disabled:!pdus.length,run:()=>{setPdus([]);setSimEvents([]);setSimCursor(-1);setHighlight([]);}},'-',{label:'Event log',checked:dockOpen&&dockTab==='events',run:()=>openDock('events')},{label:'Event list & filters',checked:dockOpen&&dockTab==='sim',run:()=>openDock('sim')},{label:'PDU list',checked:dockOpen&&dockTab==='pdus',run:()=>openDock('pdus')}]},
  {label:'Analyze',items:[{label:'Check my setup — what fails and how to fix it',shortcut:altKey('C'),run:openCheck},{label:'Ask: can this device reach that one?',run:()=>setAskOpen(true)},'-',{label:`Health check${healthCount?` (${healthCount})`:''}`,shortcut:altKey('K'),run:()=>{setAssistTab('health');setPlannerOpen(true);}},{label:'Path, lengths & budgets…',run:()=>setPathFrom(sel?.id??'')},{label:'Test & tools',children:instrumentItems(undefined,chosenCable||undefined)},{label:'Capacity & limits',run:()=>{setAssistTab('capacity');setPlannerOpen(true);}},{label:'Traffic generator',shortcut:altKey('T'),checked:trafficOpen,run:()=>setTrafficOpen(o=>!o)},{label:'OSI layers…',shortcut:altKey('O'),checked:Boolean(osiOpen),run:()=>setOsiOpen(o=>o?null:{from:sel?.id})},{label:'Inspect tables',shortcut:altKey('I'),checked:toolMode==='inspect',run:()=>chooseTool('inspect')},{label:'Explain selected connection',disabled:!(focus?.kind==='port'||chosenCable),run:()=>{if(focus?.kind==='port')setExplain({kind:'port',e:{device:focus.device,port:focus.port}});else if(chosenCable)setExplain({kind:'cable',id:chosenCable});}},{label:'Check results',checked:dockOpen&&dockTab==='check',run:()=>openDock('check')},'-',{label:'Assistant: health, suggestions & skills…',shortcut:altKey('L'),checked:plannerOpen,run:()=>{setAssistTab(undefined);setPlannerOpen(o=>!o);}}]},
  {label:'Labs',items:[{label:'Build a real place',children:placeItems},{label:'Load lab',children:labItems},{label:'Start wiring practice (4-device VLAN lab)',run:()=>{ensureNetView();replace(wiringPractice(),'Practice staged: start with the workstation → access switch link.');setNet3d(false);setStep('cables');window.setTimeout(()=>fitRef.current(),0);}},{label:'Guided exercises catalog…',shortcut:altKey('G'),run:()=>openExercisePanel()},{label:'Failure lab — break it, find it, fix it…',run:()=>setFailOpen(true)},{label:'AI job simulator (GPU fabric)…',run:()=>setAiOpen(true)},{label:'Assistant: plan a network…',run:()=>{setAssistTab('plan');setPlannerOpen(true);}},{label:'Reopen build guide',disabled:!lastGuide||Boolean(buildGuide),title:buildGuide?'The build guide is already open':!lastGuide?'Start a level or build a network to get a guide':undefined,run:()=>{if(lastGuide){setGuide(lastGuide);note(`Build guide reopened: ${lastGuide.title}. Your ticked steps are kept.`);}}}]},
  {label:'Learn',items:[...(board.bootcamp&&bootcampUi!=='open'?[{label:`Resume active bootcamp (${bootcampTrack(board.bootcamp.trackId)?.certCode??'Bootcamp'} · Module ${board.bootcamp.moduleIdx+1})`,run:()=>{setBootcampUi('open');refitIfUnmoved();}} as MenuItem]:[]),{label:'Visual Lab — Access/Trunk, NAT, STP, HSRP, ACL…',run:()=>onNavigate?.('visuals')},{label:'Live Bootcamp Bench — CCNA, Arista, Juniper, Aruba…',run:()=>setBootcampOpen(true)},{label:'Optics & Fiber — modules, cables and speeds…',run:()=>onNavigate?.('optics')},{label:'Memory Arcade — mnemonics, Match Blitz & CLI Reflex…',run:()=>onNavigate?.('arcade')},{label:'Ask Network Atlas — BGP, Home build & Q&A…',run:()=>setLearnHost('coach','ask')},{label:'CCNA 200-301 Study Plan (Labs + Pop Quizzes)…',run:()=>setLearnHost('coach','ccna')},{label:'Build a complete network… (Guided / Hints / Solo)',run:()=>startMission('full-network','Build a complete network')},{label:'Start screen (I’m new / I know some / engineer)…',run:()=>{window.dispatchEvent(new CustomEvent('atlas:open-start'));}},{label:'Learning path (Day one → Expert)…',run:()=>setLearnHost('path')},{label:'Skill drills — unlimited repetition…',run:()=>setLearnHost('drills')},{label:'Troubleshooting Academy — tickets, coach, review…',run:()=>setLearnHost('academy')},{label:'Field Handbook — tips from home to data center…',run:()=>{setHbCard(undefined);setLearnHost('handbook');}},{label:'Guide me through a difficult setup…',run:()=>{setPaletteQuery('Mission: ');setPaletteOpen(true);}},{label:'Day one · lesson 1: What is a network?',run:()=>openLadderItem({id:'dayone:'+DAY_ONE[0].id,kind:'dayone',ref:DAY_ONE[0].id,title:DAY_ONE[0].title})},{label:'Protocol Lab — which protocol and why?…',run:()=>setLearnHost('protolab')},{label:'App first run (add, cable, address, ping)',run:()=>{restartFirstRun();setPingedOk(false);}},...(ob.tier!=='all'?[{label:'Show everything (all tools)',run:()=>{setTier('all');note('Every tool is showing now. Learn ▸ Start screen brings the beginner view back.');}} as MenuItem]:[]),'-',{label:'Career path (home → data center)…',run:()=>setCareerOpen(true)},{label:'How-to guides…',run:()=>setHowtoOpen(true)},{label:'Guided exercises',shortcut:altKey('G'),checked:guideOpen,run:()=>{if(guideOpen)setGuideOpen(false);else openExercisePanel();}},{label:'Procedures library (real-world steps)…',run:()=>openProcedures()},{label:'Walk me through it (hands-on)',children:[...new Set([...Object.keys(STEP_TARGETS),...Object.keys(WALK_BUILTIN)])].filter(id=>procedureById(id)).map(id=>({label:procedureById(id)?.title??id,run:()=>startWalk(id)}))},{label:'Take the guided tour',run:()=>setTourOpen(true)},{label:'Activities',children:[{label:board.activity?`Open: ${board.activity.title}`:'Open activity…',run:()=>{setActivityAuthor(false);setActivityView(true);openDock('check');}},{label:'Create / import activity (author)…',run:()=>{setActivityAuthor(true);setActivityView(true);openDock('check');}}]},'-',{label:'Learning level',children:(['beginner','intermediate','expert'] as const).map(v=>({label:v[0].toUpperCase()+v.slice(1),checked:level===v,run:()=>setLevel(v)}))},{label:'My skills & next steps',run:()=>{setAssistTab('skills');setPlannerOpen(true);}},{label:'Keyboard shortcuts',shortcut:'?',run:()=>setHelpOpen(true)}]},
 ];
 let ctxItems:MenuItem[]=[],ctxTitle='';
 if(ctx){
  const dv=ctx.id?at(board,ctx.id):undefined;
  const devMenu=(dv:Device):MenuItem[]=>{const others=board.devices.filter(v=>v.id!==dv.id&&ports(v).length);return [...(noNetCfg(dv)?(hasFacilityPanel(dv)||dv.kind==='patch'?[{label:dv.kind==='patch'?'Fiber map…':'Facility…',run:()=>openConfig(dv.id,'config')} as MenuItem]:[]):[{label:'Configure…',run:()=>openConfig(dv.id,'config')} as MenuItem]),...(!noNetCfg(dv)&&!isHostDev(dv)?[{label:'Open CLI',run:()=>openCLI(dv.id)} as MenuItem]:[]),...(isHostDev(dv)?[{label:'Desktop (IP config, command prompt)',run:()=>openConfig(dv.id,'desktop')} as MenuItem,{label:/windows|optiplex|win/i.test(`${dv.modelKey??''} ${dv.reference??''} ${dv.name}`)?'Open Command Prompt':'Open terminal (shell)',run:()=>{if(configurableByCli(dv))openCLI(dv.id);else{openDesktopApp(dv.id,'cmd');openConfig(dv.id,'desktop');}}} as MenuItem]:[]), /* v41 QA: hosts reach their shell from the map's right-click menu */{label:'Physical & health',run:()=>openConfig(dv.id,'physical')},{label:'360° view & teardown',run:()=>showChassis(dv.id)},{label:'Inspect tables',run:()=>setInspectId(dv.id)},{label:'Zoom to device',run:()=>focusDeviceWithBeacon(dv.id)},{label:'Trace path & cable lengths…',run:()=>setPathFrom(dv.id)},...(ports(dv).length>2&&dv.kind!=='patch'?[(show2D&&!worldMode&&!diagramShownRef.current?{label:'Configure several ports…',run:()=>bulkSelect(dv.id,'free')}:{label:'Configure several ports…',disabled:true,title:'Pick several ports on the 2D map (or one at a time from Configure ▸ Physical)'}) as MenuItem]:[]),...(dv.net&&board.devices.some(o=>o.id!==dv.id&&o.kind===dv.kind)?[{label:'Copy settings to…',children:board.devices.filter(o=>o.id!==dv.id&&o.kind===dv.kind).slice(0,20).map(o=>({label:o.name,run:()=>copySettings(dv.id,o.id)}))} as MenuItem]:[]),...(hasIp(dv.id)?[{label:'OSI layers from here…',run:()=>setOsiOpen({from:dv.id})} as MenuItem]:[]),'-',
    ...(dv.kind==='switch'&&freeCopper(board,dv.id).length?[{label:'Add many devices to it…',run:()=>setBulkFor({hub:dv.id})} as MenuItem]:[]),{label:'Connect automatically to',disabled:!others.length,children:others.slice(0,20).map(v=>({label:v.name,run:()=>autoConnect(dv.id,v.id)}))},
    ...(hasIp(dv.id)?[{label:'Ping from here to',children:(()=>{const out:Device[]=[];for(const v of board.devices){if(out.length>=20)break;if(v.id!==dv.id&&hasIp(v.id))out.push(v);}return out;})().map(v=>({label:`${v.name} (${targetIp(v.id)})`,run:()=>runPdu(dv.id,v.id)}))} as MenuItem,{label:'Send traffic to',children:(()=>{const out:Device[]=[];for(const v of board.devices){if(out.length>=20)break;if(v.id!==dv.id&&hasIp(v.id))out.push(v);}return out;})().map(v=>({label:v.name,run:()=>{setFlows(f=>[...f,{id:'f'+Date.now().toString(36),src:dv.id,dst:v.id,proto:'tcp',rateMbps:100,app:'web'}]);setTrafficOn(true);setTrafficOpen(true);}}))} as MenuItem]:[]),'-',
    ...(dv.kind!=='patch'?[{label:dv.power?'Power off':'Power on',run:()=>patch(dv.id,{power:!dv.power},`${dv.name}: power ${dv.power?'off':'on'}.`)} as MenuItem]:[]),(show2D&&!worldMode&&!diagramShownRef.current?{label:'Rotate',run:()=>rotateDevice(dv.id)}:{label:'Rotate',disabled:true,title:'Rotation is set on the 2D network map — switch to it to turn this device'}),{label:'Duplicate',run:()=>duplicateDevice(dv.id)},
    ...(()=>{const stackItems:MenuItem[]=[
      ...(board.devices.filter(o=>o.id!==dv.id).length?[{label:'Stack on top of',children:board.devices.filter(o=>o.id!==dv.id).slice(0,20).map(o=>({label:`${o.name}${o.rack?` (U${o.unit})`:''}`,run:()=>stackOnto(dv.id,o.id)}))} as MenuItem]:[]),
      ...(dv.stackOn||board.devices.some(x=>x.stackOn===dv.id)?[{label:'Unstack to desk / bench',run:()=>{const r=unstackDevice(board,dv.id);update(r.board,r.message);}} as MenuItem]:[]),
      ...(dv.kind==='switch'?[{label:'Create & stack switch on top',run:()=>addOnTopOf(dv.id)} as MenuItem]:[]),
    ];return stackItems.length?[{label:'Stack (desk / rack)',children:stackItems} as MenuItem]:[];})(),
    ...(board.sites?.length?[{label:'Building',children:[...board.sites.map(s=>({label:s.name,checked:dv.site===s.id,run:()=>{const r=moveDeviceToSite(board,dv.id,s.id);let nb=r.board;for(const ch of nb.devices)if(ch.stackOn&&stackRoot(nb,ch).id===dv.id&&ch.site!==s.id)nb=assignDeviceByDrop(nb,ch.id,s.id).board;if(r.message)update(nb,r.message);}})),...(dv.site?['-' as MenuItem,{label:'Remove from building',run:()=>{const r=moveDeviceToSite(board,dv.id,null);let nb=r.board;for(const ch of nb.devices)if(ch.stackOn&&stackRoot(nb,ch).id===dv.id&&ch.site)nb=assignDeviceByDrop(nb,ch.id,null).board;if(r.message)update(nb,r.message);}}]:[])]} as MenuItem]:[]),
    {label:'Rack & shelf',children:[
      ...(dv.rack?[{label:`Move up 1U ↑ (from U${dv.unit})`,run:()=>nudgeRack(dv.id,1)} as MenuItem,{label:`Move down 1U ↓ (from U${dv.unit})`,run:()=>nudgeRack(dv.id,-1)} as MenuItem,{label:'Remove from rack (to desk / bench)',run:()=>unrack(dv.id)} as MenuItem,'-' as MenuItem]:[]),
      ...board.racks.map(r=>({label:`${ZERO_U_MODELS.has(dv.modelKey??'')?'Mount 0U side-channel in':deviceUnits({...dv,shelfU:undefined})>0?'Mount in':'Place on 1U shelf in'} ${rackLabel(board,r.id)} · ${r.name}`,checked:dv.rack===r.id,run:()=>mountTo(dv.id,r.id)})),
      ...(board.racks.length?['-' as MenuItem]:[]),
      {label:'+ New 19" 42U rack & mount here',run:()=>mountInNewRack(dv.id,'eia19')},
      {label:'+ New Open Rack V3 & mount here',run:()=>mountInNewRack(dv.id,'orv3')},
    ]},'-',
    {label:'Delete',danger:true,run:()=>removeById(dv.id)}];};
  if(ctx.kind==='device'&&dv){ctxTitle=dv.name;ctxItems=devMenu(dv);}
  if(ctx.kind==='port'&&dv&&ctx.port){const e={device:dv.id,port:ctx.port},c=cableAt(board,e),name=realPortName(dv,ctx.port),down=dv.disabled.includes(ctx.port);ctxTitle=`${dv.name} · ${name}`;
   // v33 (B8): ports fill most of a chassis face — keep the device's own menu one step away
   ctxItems=[{label:`Device: ${dv.name}`,children:devMenu(dv)},'-',{label:'Configure port…',run:()=>{inspectPort(e);revealInspector();}},{label:'Explain this port & connection',run:()=>setExplain({kind:'port',e})},'-',
    {label:down?`Enable (${actionPhrase(dv,'no-shutdown',{port:ctx.port})||'admin up'})`:`Disable (${actionPhrase(dv,'shutdown',{port:ctx.port})||'admin down'})`,run:()=>patch(dv.id,{disabled:down?dv.disabled.filter(x=>x!==ctx.port):[...dv.disabled,ctx.port!]},`${dv.name} ${name}: ${portAdminPhrase(dv,ctx.port!,down)}.`)},
    ...(c?[{label:'Test with',children:instrumentItems(cableMediaOf(c),c.id,e)} as MenuItem,{label:'Unplug cable',run:()=>unplug(c.id)} as MenuItem,{label:'Explain the cable',run:()=>setExplain({kind:'cable',id:c.id})} as MenuItem]:[{label:'Connect from here (automatic)',run:()=>{setPendingCable(null);setAutoCable(e);note(`Automatic: from ${endpointLabel(board,e)}. Click the far-end port.`);}} as MenuItem,{label:'Plug a cable',children:cablesForPort(board,e).map(ty=>({label:CABLE_TYPES[ty].label,run:()=>takeCable(ty,e)}))} as MenuItem]),
    ...(()=>{const opts=opticsForPort(dv,ctx.port!).filter(o=>o!=='empty'),cur=seatedModule(dv,ctx.port!);if(!opts.length||!isCagePort(dv,ctx.port!)||!cageOf(dv,ctx.port!))return [];return ['-' as MenuItem,{label:'Module options…',run:()=>openPicker({end:e})} as MenuItem,...(cur&&cur!=='empty'?[{label:`Remove ${cur} optic (hands-on)…`,run:()=>opticSwap(dv,ctx.port!,'empty')} as MenuItem]:[{label:'Insert optic (hands-on)',children:opts.map(o=>({label:o,run:()=>opticSwap(dv,ctx.port!,o)}))} as MenuItem])];})(),
    ...(dv.kind!=='patch'&&!isHostDev(dv)?['-' as MenuItem,{label:`show interfaces ${name}`,run:()=>runCommands({device:dv.id,lines:[`show interfaces ${name}`]})} as MenuItem]:[])];}
  if(ctx.kind==='cable'){const c=board.cables.find(x=>x.id===ctx.id);if(c){ctxTitle=cableLabel(c);const types=cableTypesForPair({...board,cables:board.cables.filter(x=>x.id!==c.id)},c.a,c.b);
   ctxItems=[{label:'Test with',children:instrumentItems(cableMediaOf(c),c.id)},{label:'Explain this cable',run:()=>setExplain({kind:'cable',id:c.id})},{label:'Inspect link',run:()=>openLink(c.id,{inspectOnly:true})},{label:'Highlight',run:()=>setHighlight([c.id])},...(types.length>1?[{label:'Change cable type',children:types.map(ty=>({label:CABLE_TYPES[ty].label,checked:c.type===ty,run:()=>{const r=applyCableAction(board,c.id,{kind:'type',type:ty});if(r.board&&r.board!==board)update(r.board,r.reason);else note(r.reason);}}))} as MenuItem]:[]),'-',{label:'Unplug',danger:true,run:()=>unplug(c.id)}];}}
  if(ctx.kind==='canvas'){ctxTitle=diagramShown?'Network diagram':view==='dc'?'Data Center':'Network map';
   ctxItems=[{label:'Add device here',children:addItems},...(!diagramShown?[{label:'Add note here',run:()=>{if(!ctx.pt)return;setNotes(v=>[...v,{id:'n'+Date.now().toString(36),x:Math.round(ctx.pt!.x),y:Math.round(ctx.pt!.y),text:'Note',view}]);}} as MenuItem]:[]),'-',{label:'Plan a network…',run:()=>{setAssistTab('plan');setPlannerOpen(true);}},{label:'Load lab',children:labItems},'-',{label:'Tidy layout',disabled:board.devices.length<2||view!=='network',run:()=>tidyLayout()},{label:'Fit map',run:fitMap},...(view==='dc'?[{label:'Add 19-inch rack',run:()=>quickRack()} as MenuItem,{label:'Add Open Rack V3',run:()=>quickRack('orv3')} as MenuItem]:[])];}
 }
 // v33 (B2): with the inspector open on a narrower screen the build guide folds to a rail; clicking it unfolds it
 // activity badge in the header ("3 of 7 checks pass"), recomputed when the logic changes
 const activitySummary=useMemo(()=>{if(!board.activity)return '';try{return checkActivity(board,board.activity).summary;}catch{return '';}},
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [board.activity,logicV]);
 // legend link-state counts (only computed while the legend is open)
 const legendCounts=useMemo(()=>{if(!(showLegend&&legendOpen))return null;let blk=0,err=0,susp=0,admin=0,nocar=0;
  try{const st=rt.stp(board);blk=new Set(st.ports.filter(p=>p.state==='blocking').map(p=>p.device+':'+p.port)).size;}catch{/* no STP */}
  for(const c of board.cables){const da=at(board,c.a.device),db=at(board,c.b.device);if(da?.disabled.includes(c.a.port)||db?.disabled.includes(c.b.port)){admin++;continue;}
   let ls:{up:boolean;reason?:string}|undefined;try{ls=linkStateOf(board,c.id);}catch{ls=undefined;}const why=ls?.reason??'';
   if(/err-?disabled/i.test(why))err++;else if(/suspend/i.test(why))susp++;else if(ls&&!ls.up)nocar++;}
  return {blk,err,susp,admin,nocar};
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[showLegend,legendOpen,logicV]);
 // ── v34 header context: breadcrumb, unsaved work, selection chip ──
 const crumbSel=focus?('id' in focus?at(board,focus.id):at(board,focus.device)):pick?at(board,pick):undefined;
 /* v44: one breadcrumb for where you are — World › site (when you came from the city) › workspace › view › device › port › panel */
 const activePlace=worldPlace?.page===(view==='dc'?'datacenter':'network')?worldPlace:null;
 const placeSite=board.sites?.find(s=>s.id===activePlace?.siteId),placeZone=placeSite?.zones?.find(z=>z.id===activePlace?.zoneId);
 const wr=activePlace?{siteId:placeSite?.id,siteName:placeSite?.name??'Outside any building',zone:placeZone?.name}:undefined;
 const worldCrumbs:{label:string;run?:()=>void;cls?:string}[]=!worldMode&&wr?[{label:'World',cls:'crumb-world',run:()=>{worldReturn.back();onNavigate?.('world');}},{label:wr.zone?`${wr.siteName} · ${wr.zone}`:wr.siteName}]:[];
 const dcContextSite=board.sites?.find(s=>s.id===dcSiteId);
 const crumbs0:{label:string;run?:()=>void;cls?:string}[]=worldMode?(plansMode?[{label:'Project Studio',run:()=>onNavigate?.('studio')},{label:'Plans'}]:[{label:'World'}]):view==='network'?[{label:'Network Builder',run:()=>{setFocus(null);setPick('');}},{label:diagramShown?'Diagram':show2D?'2D map':'3D bench'},...(crumbSel?[{label:crumbSel.name}]:[]),...(focus?.kind==='port'&&crumbSel?[{label:realPortName(crumbSel,focus.port)}]:[])]
  :[{label:'Data Center',run:()=>{setFocus(null);setPick('');}},...(dcContextSite&&wr?.siteId!==dcContextSite.id?[{label:dcContextSite.name}]:[]),{label:dcFloor?'Data hall floor plan':three?'3D racks':`Rack elevation (${dcSide})`},
   ...(crumbSel?.rack?[{label:board.racks.find(r=>r.id===crumbSel.rack)?.name??'Rack',run:()=>{setFocus(null);}},{label:crumbSel.zeroU?`0U ${crumbSel.zeroU.side}`:`U${crumbSel.unit}`},{label:crumbSel.name}]:crumbSel?[{label:'Staging bench'},{label:crumbSel.name}]:[])];
 /* v48 re-check: unsaved-change counts are cached per device object (an edit replaces only the edited device), so an edit on a
    2000-device world diffs one running-config, not all of them (~0.35 s) */
 const unsavedDevs=useMemo(()=>board.devices.flatMap(d=>{let n=unsavedMemo.get(d);if(n===undefined){try{n=noNetCfg(d)||isHost(d)?0:unsavedCount(d);}catch{n=0;}unsavedMemo.set(d,n);}return n>0?[{id:d.id,name:d.name,n}]:[];}),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [logicV]);
 const stockLab=useRef(resume?.stockLab??false);
 // Only committed renders count. No cleanup-time storage write or late restoration
 // can win a race with the next screen's explicit Open request.
 useLayoutEffect(()=>{rememberBuilder({
  board,projectId,projectName,projectNotes,saved,exportedBoard:exportedBoard.current,stockLab:stockLab.current,
  history:hist.current,undoBoard,undoAfter:undoAfter.current,undoKind:undoKind.current,
  viewProp,cam2d,viewCams:viewCams.current,net3d,diagramOn,three,dcFloor,dcSide,dcSitePick,worldIn3D,worldPlace,
  pick,focus,multi,portSel,selCables,chosenCable,traceId,highlight,configPort,liveOpen,inspTab,tools,tool,toolMode,trayOpen,ws,dockOpen,dockTab,cliSt,camFit:view!=='network'||!show2D?viewFits.current.get('network'):lastFit.current&&Math.abs(lastFit.current.zoom-cam2d.zoom)<.002&&Math.abs(lastFit.current.x-cam2d.x)<2&&Math.abs(lastFit.current.y-cam2d.y)<2?{w:mapSize.w,h:mapSize.h}:undefined,
  simMode,pdus,pduSeq:pduSeq.current,simEvents,simCursor,scenarios,scenario,scenarioPdus:scenarioPdus.current,flows,trafficOn,
  progress,level,experience:ob.experience,guideOpen,exLive:exLive.current,guideHidden,howto,buildGuide,lastGuide,guideAssist:guideAssist.current,walk,missionRef,
 });});
 const layoutDirty=board.devices.length>0&&exportedBoard.current!==board&&hist.current.past.length>0;
 useEffect(()=>{setActiveProject({id:projectId,name:projectName,notes:projectNotes||undefined,dirty:layoutDirty});},[projectId,projectName,projectNotes,layoutDirty]);
 function writeMemAll(){let b=board;const done:string[]=[];for(const u of unsavedDevs){const d=at(b,u.id);if(!d)continue;try{/* each device saves in its own syntax (write memory, commit, nv config save, execute backup …) */const sv=commandsFor(d,'save');if(sv.kind!=='cli')continue;let ses=consoleStartCli(d);for(const l of sv.lines){const r=runLiveCli(b,u.id,ses,l,rt);b=r.board??b;ses=r.session??ses;}done.push(`${d.name} (${actionPhrase(d,'save')||'save'})`);}catch{/* skip */}}
  update(b,`Saved ${done.length} device${done.length===1?'':'s'}: ${done.join(', ')} — startup configs now match running.`);setUnsavedOpen(false);}
 const guideSessions=useRef(new Map<string,CliSession>()),rtRef=useRef(rt);rtRef.current=rt;
 // v38 QA P0-1: how-to / DC guides type their steps like build guides (console or host shell), so Do it for me / Do the rest work for every step
 const howSessions=useRef(new Map<string,CliSession>());
 const typedHow=useMemo(()=>{if(!howto)return null;howSessions.current=new Map();try{return withTyping(howto,()=>rtRef.current,howSessions.current);}catch{return howto;}},[howto]);
 /** "Type it in the CLI / shell" for a step without its own apply: host steps go to the host's shell (Desktop), never the device CLI (QA P0-2) */
 const panelCrumb=missionRef?`Mission: ${missionRef.title??missionRef.id}`:learnHost==='handbook'?'Field Handbook':learnHost==='academy'?'Troubleshooting Academy':learnHost==='coach'?(coachEntry.tab==='ccna'?'CCNA 200-301 Study Plan':'Ask Network Atlas'):learnHost==='drills'?'Skill drills':learnHost==='path'?'Learning path':learnHost==='protolab'?'Protocol Lab':typedHow?`How-to: ${typedHow.title}`:careerOpen?'Career':checkOpen?'Check my setup':'';
 const crumbs=[...worldCrumbs,...crumbs0,...(panelCrumb&&!worldMode?[{label:panelCrumb,cls:'crumb-panel'}]:[])];
 const guideTypeCli=(device:string,lines:string[],shell?:'console'|'host')=>{const d=at(board,device);if(!d)return;
  if(shell==='host'||(isHost(d)&&!configurableByCli(d))){let b=board;const out:string[]=[];const os=hostOs(d),linux=os!=='windows',appl=os==='appliance';const prev=readHostPrompt(device);let log=prev?.log??(appl?`Embedded Appliance Shell (${d.name}) — type 'show ip' or 'help'\n`:linux?`Last login: lab console\n`:`Network Atlas PC Command Line 1.0\n`);const hp=hostPrompt(d),ps=linux?(hp.endsWith(' ')?hp:`${hp} `):'C:\\>';
   for(const ln of lines){const r=runHostCommand(b,rt,device,ln);b=r.board;out.push(r.output.split('\n')[0]??'');log=(log+ps+ln+'\n'+r.output+(r.output&&!r.output.endsWith('\n')?'\n':'')).slice(-20000);emitCommand(device,ln,r.output);}
   writeHostPrompt(device,{log,cmd:'',hist:[...lines.slice().reverse(),...(prev?.hist??[])].slice(0,30),remotePs:null},boardGeneration());
   openDesktopApp(device,'cmd');guideOpenCli(device,'host');syncHostPromptUI(device);
   if(b!==board)update(b,`${d.name}: ${lines.join('; ')}`);else note(`${d.name}: ${out.filter(Boolean).slice(-1)[0]??'done'}`);return;}
  openCLI(device);runCommands({device,lines} as GuideCommands);};
 /* links a guide step left unplugged, once that guide is closed or the page reloads */
 const handOpen=useMemo(()=>!howto&&!buildGuide&&handWaiting(board).length>0,[board,howto,buildGuide]);
 const buildHow=useMemo(()=>{if(!buildGuide)return null;guideSessions.current=new Map();try{return buildGuideHowTo(buildGuide.title,buildGuide.steps,()=>rtRef.current,guideSessions.current);}catch{return null;}},[buildGuide]);
 const guideOpenCli=(dev:string,shell?:'console'|'host')=>{const d=at(board,dev);if(!d)return;select(dev);setFocus({kind:'device',id:dev});
  if(shell==='host'||(['workstation','server','phone','ap'].includes(d.kind)&&!configurableByCli(d))){if(shell==='host')openDesktopApp(dev,'cmd');setLiveOpen(false);setInspTab('desktop');}else if(!configurableByCli(d)){setLiveOpen(false);setInspTab('config');}else if(cliBottom){setFocus(null);setLiveOpen(false);showCli(dev);}else setLiveOpen(true);};
 /** v38: the navigation "Show me" uses (ui/highlight.ts): map, inspector tabs, rack elevation, menus, data-center views */
 /** v38 QA P1-5: "Show me" frames a device with context — moderate zoom (the device ≈ a third of the free width, never
     closer than 2.2×), centred in the map area left of the guide panel and right of the tool rail. */
 function guideFrame(id:string){const dv=at(board,id);if(!dv)return;if(!show2D){if(view==='network')setNet3d(false);else setThree(false);}
  const [cx,cy]=nodeCoords(dv),ps=panelSpec(dv),b=camBox(),g=document.querySelector('.scene.full-canvas > aside.guide2:not(.g2-collapsed), .scene.full-canvas > section.lab-guide')?.getBoundingClientRect(),m=diagram.current?.getBoundingClientRect();
  const left=64,right=g&&m&&g.left<m.right?Math.max(0,m.right-g.left+12):12,freeW=Math.max(200,b.W-left-right),base=Math.min(b.W/BASE_W,b.H/BASE_H);
  const zz=Math.max(.16,Math.min(2.2,.34*freeW/(ps.w*base),.4*b.H/(ps.h*base)));
  const L0=letterbox({x:0,y:0,zoom:zz},b),sx=left+freeW/2,sy=b.H*.45;glideCamera({zoom:Number(zz.toFixed(3)),x:Math.round(cx-(sx-L0.ox)/L0.k),y:Math.round(cy-(sy-L0.oy)/L0.k)});}
 const guideHosts:HighlightHosts={frameDevice3d:!show2D&&!floorMode&&!chassisOpen?async id=>{if(!at(board,id))return false;select(id);return (await tour.focusDevice(id,{host:view==='dc'?'3d-racks':'3d-bench'})).ok;}:undefined,zoomToDevice:id=>{if(location.hash==='#datacenter'&&!at(board,id)?.rack)location.hash='network';guideFrame(id);},select:id=>select(id),inspectPort:e=>inspectPort(e),
  openTab:(id,tab)=>{const dv=id??pick;if(!dv)return;if(tab==='cli')openCLI(dv);else if(tab==='facility'){select(dv);setFocus({kind:'device',id:dv});setLiveOpen(false);setInspTab('facility');}else openConfig(dv,tab);},
  openDc:(siteId,v,focus)=>{if(location.hash!=='#datacenter')location.hash='datacenter';const floorish=v==='floor'||v==='design'||v==='monitor'||v==='bringup'||v==='hall3d'||v==='facility';setDcSitePick(siteId);setThree(false);setDcFloor(floorish);
   setDcShow(d=>({mode:v==='monitor'?'monitor':v==='bringup'?'bringup':v==='design'||v==='floor'?'design':d?.mode,view:v==='hall3d'?'3d':'2d',focus,n:(d?.n??0)+1}));},
  openRack:(rack,_u,dev)=>{if(location.hash!=='#datacenter')location.hash='datacenter';setDcFloor(false);setThree(false);if(dev){window.setTimeout(()=>{zoomToDevice(dev);select(dev);},120);}else void rack;},
  openMenu:path=>{const bar=document.querySelector('[role=menubar]');const top=[...(bar?.querySelectorAll<HTMLElement>('[role=menuitem]')??[])].find(e=>e.textContent?.trim()===path[0]);if(!top)return false;top.click();
   let ok=true;for(const name of path.slice(1,-1)){const it=[...document.querySelectorAll<HTMLElement>('.menu-list [role=menuitem]')].reverse().find(e=>(e.textContent??'').trim().startsWith(name));if(!it){ok=false;break;}it.click();}return ok;},
  panBy:(dx,dy)=>{glideCamera(panBy(camNow(),camBox(),-dx,-dy),260);}};
 /** v38: put a dockable panel in its place — docked in the page flow with a grip and an inner resize border, or
     floating in the workspace layer as a window (grip, 8 resize handles); a phone keeps the original element. */
 /* v39 (B-10): the career / How-to panel stops above a bottom-docked device tray instead of covering it */
 const pathHostStyle=desk&&!chassisOpen&&!floorMode&&ws.tray.mode!=='float'&&ws.tray.edge==='bottom'&&trayOpen?{bottom:`calc(${ws.tray.size+10}px)`}:undefined; /* and above a docked bottom dock, like .path-host */
 const wsWrap=(id:PanelId,el:ReactElement):ReactElement=>{
  if(!desk||chassisOpen)return el;
  const p=ws[id],floating=p.mode==='float'||Boolean(id==='inspector'&&p.maximized),ref=(n:HTMLDivElement|null)=>{panelEls.current[id]=n;},get=()=>panelEls.current[id];
  const vertical=floating||p.edge==='left'||p.edge==='right';
  const inner=id==='tray'?cloneElement(el as ReactElement<{layout?:string}>,{layout:vertical||p.size>140?'grid':'strip'}):el;
  const il=id==='inspector'&&focusCard?linkFor('inspector'):undefined;
  const title=id==='tray'?'Device tray':id==='inspector'?(focusCard?(focusDevice?<>{il?.label==='CLI'?'CLI':il?.label==='Desktop'?'Desktop':'Configure'}{il?<LinkChip link={il} name={focusDevice.name} onShow={zoomToDevice}/>:` · ${focusDevice.name}`}</>:'Configure'):'Build workflow'):'Tools';
  const collapse=id==='tray'?{collapsed:!trayOpen,toggle:()=>setTrayOpen(o=>!o)}:id==='inspector'?{collapsed:p.collapsed,toggle:()=>setWs(l=>({...l,inspector:{...l.inspector,collapsed:!l.inspector.collapsed}}))}:undefined;
  const grip=<PanelGrip api={wsApi} id={id} panel={get} title={title} compact={id==='rail'} collapse={collapse}>
   {id==='inspector'&&<button type="button" className="ws-btn" aria-pressed={Boolean(p.maximized)} aria-label={p.maximized?'Restore configure window':'Maximize configure window'} title={p.maximized?'Restore':'Maximize (fill the workspace)'} onClick={()=>setWs(l=>({...l,inspector:{...l.inspector,maximized:!l.inspector.maximized,collapsed:false}}))}>{p.maximized?'❐':'⤢'}</button>}
  </PanelGrip>;
  const cls=`ws-panel ws-${id}${il?' is-linked':''}${floating?' ws-float':' ws-dock edge-'+p.edge}${p.maximized?' ws-max':''}${(id==='inspector'&&p.collapsed)||(id==='tray'&&!trayOpen)?' ws-collapsed':''}${id==='tray'&&vertical?' ws-vertical':''}`;
  const body=<div className={cls} ref={ref} data-panel={id} style={floating&&!p.maximized?{left:p.float.x,top:p.float.y,width:p.float.w,height:id==='rail'?undefined:p.float.h}:undefined}>{grip}<div className="ws-body">{inner}</div><ResizeHandles api={wsApi} id={id} panel={get}/></div>;
  if(floating){const layer=wsLayer.current;return layer&&wsLayerOn?createPortal(body,layer):<></>;}
  return body;};
 // v37 UX-19: entering the World page starts with no selection carried over from the map
 useEffect(()=>{if(worldMode){setPick('');setFocus(null);setMulti([]);}},[worldMode]); // eslint-disable-line react-hooks/exhaustive-deps
 const selChip:ReactNode=(()=>{const d=crumbSel;if(!d||worldMode)return null; /* v37 UX-19: the World page has no map selection */
  if(focus?.kind==='port'){const c=board.cables.find(x=>x.a.device===d.id&&x.a.port===focus.port||x.b.device===d.id&&x.b.port===focus.port),far=c?(c.a.device===d.id?c.b:c.a):undefined,fd=far?at(board,far.device):undefined;let mode='';try{const pr=portProfile(d,focus.port);mode=pr.mode==='trunk'?' · trunk':` · access VLAN ${pr.vlan}`;}catch{/* not a switchport */}
   return <span className="sel-chip" role="note" aria-label="Selection" title={`${d.name} ${realPortName(d,focus.port)}${fd&&far?` → ${fd.name} ${realPortName(fd,far.port)}`:' · not cabled'}`}>Selected: <b>{d.name} {realPortName(d,focus.port)}</b>{fd&&far?<> → {fd.name} {realPortName(fd,far.port)}</>:' · not cabled'}{mode}</span>;}
  return <span className="sel-chip" role="note" aria-label="Selection" title={d.name}>Selected: <b>{d.name}</b>{(()=>{try{return ` · ${deviceModelLabel(d)}`;}catch{return '';}})()}{d.rack?` · ${board.racks.find(r=>r.id===d.rack)?.name??''} U${d.unit}`:''}</span>;})();
 // Check results: the open build guide's commissioning checks, else the health findings
 const checkRows=useMemo(()=>{if(!dockOpen||dockTab!=='check')return [] as {title:string;ok:boolean;detail:string;device?:string}[];
  if(buildGuide){try{return runChecks(board,buildGuide.steps).map(r=>({title:r.title,ok:r.ok,detail:r.detail,device:buildGuide.steps[r.step]?.device}));}catch{/* fall through */}}
  return allAdvice.slice(0,40).map(a=>({title:a.title,ok:false,detail:(a as {why?:string}).why??'',device:a.target.device}));
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[dockOpen,dockTab,board,buildGuide,allAdvice]);
 // v33 (B13): on phones the guide / career panels are bottom sheets with three snap points (peek · half · full)
 const trayLevel=buildGuide?((progress as CareerProgress).career?.current as CareerLevelId|undefined):undefined,trayScope=useMemo(()=>levelTray(trayLevel),[trayLevel]); // v37: the tray shows the level's gear (Show all lifts it)
 // v37 N6: the Front/Rear hint belongs to the elevation — switching to 3D racks or the floor plan replaces it
 useEffect(()=>{if(/^(Rear view:|Front view\.)/.test(notice))note(three?'3D racks: drag to orbit, scroll to zoom.':dcFloor?'Data hall floor plan.':dcSide==='rear'?rearViewNote(board):'Front view.');},[three,dcFloor]); // eslint-disable-line react-hooks/exhaustive-deps
 const [sheetSnap,setSheetSnap]=useState<'peek'|'half'|'full'>('half');sheetSnapRef.current=sheetSnap;
 // v37 UX-14: on a phone a level / guide opens with the sheet peeking, so the map it describes is readable; refit on snap change
 const guideOn=Boolean(buildGuide);
 useEffect(()=>{if(guideOn&&mapSize.w>0&&mapSize.w<=600)setSheetSnap('peek');},[guideOn]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(!(mapSize.w>0&&mapSize.w<=600)||!show2D||!board.devices.length)return;const t=window.setTimeout(()=>fitRef.current(),80);return()=>window.clearTimeout(t);},[sheetSnap]); // eslint-disable-line react-hooks/exhaustive-deps
 const sheetHandle=<button type="button" className="sheet-handle" aria-label={`Panel size: ${sheetSnap} — tap to change`} onClick={()=>setSheetSnap(v=>v==='peek'?'half':v==='half'?'full':'peek')}><i/></button>;
 const pxPerUnit=Math.min(mapSize.w/Math.max(1,vw),mapSize.h/Math.max(1,vh)); // screen px per map unit (faceplate micro-text LOD)
 // Contextual toolbar floating above the selected device: the most useful next tools, right where the learner is looking.
 let selToolbar:ReactNode=null;
 if(show2D&&view==='network'&&sel&&multi.length<2&&/* v44 QA P1-2: a group selection has its own bar */!quiet&&!pendingCable&&autoCable===undefined&&!chassisOpen&&!dragId&&!welcome&&!tourOpen&&!helpOpen&&!paletteOpen&&!historyOpen){const [sx,sy]=toScreen(...nodeCoords(sel)),k=Math.min(mapSize.w/vw,mapSize.h/vh),h=panelSpec(sel).h/2*k;
  // v33 (B2): stay inside the visible canvas (clear of the build guide / side panels) and on the side of the device
  // (above or below) that covers the fewest other devices
  // v38: the guide panel docks on the right (its live width), the tool rail stays on the left
  const g2=document.querySelector('.scene.full-canvas > aside.guide2.g2-dock')?.getBoundingClientRect(),guideW=70,rightW=Math.max((guideOpen||plannerOpen)?410:10,g2?g2.width+10:0);
  // the map's live size (the inspector / dock can resize it between ResizeObserver callbacks)
  const mapW=diagram.current?.clientWidth||mapSize.w,mapH=diagram.current?.clientHeight||mapSize.h;
  const tbW=selTbW.current||380,tbH=44,lo=guideW+tbW/2,hi=Math.max(lo,mapW-rightW-tbW/2),clampX=(v:number)=>Math.max(lo,Math.min(hi,v)),w2=panelSpec(sel).w/2*k;
  // obstacles: the drawn device bodies as laid out last frame (real faceplate / far-zoom shapes); model boxes on huge boards
  const domBoxes=(():number[][]|null=>{const host=diagram.current;if(!host||board.devices.length>300)return null;const o=host.getBoundingClientRect(),out:number[][]=[];
   for(const g of host.querySelectorAll<SVGGElement>('[data-device]')){if(g.getAttribute('data-device')===sel.id)continue;const f=g.querySelector(':scope > [role=button] .faceplate, :scope > [role=button] .far-face')??g.querySelector(':scope > [role=button]');if(!f)continue;const r=f.getBoundingClientRect();if(!r.width)continue;out.push([r.left-o.left,r.top-o.top-14,r.right-o.left,r.bottom-o.top]);}
   return out.length?out:null;})();
  const boxes=domBoxes??board.devices.filter(d=>d.id!==sel.id).map(d=>{const [qx,qy]=toScreen(...nodeCoords(d)),ps=panelSpec(d);return [qx-ps.w/2*k,qy-ps.h/2*k-14,qx+ps.w/2*k,qy+ps.h/2*k];});
  const fsU=kScale>1.5?11*1.5/kScale:kScale<.95?Math.min(lblCap*11,11/kScale):11,scU=kScale>1.5?1.5/kScale:kScale<.95?Math.min(lblCap,1/kScale):1,nmW=(20*scU+(sel.name.length+2)*fsU*.6)*k,selBox0=[sx-w2-4,sy-h-22*k,Math.max(sx+w2+4,sx-w2+nmW),sy+h+4]; /* chassis + its name row */
  const selBox=(()=>{const host=diagram.current,g=host?.querySelector(`[data-device="${CSS.escape(sel.id)}"]`);const f=g?.querySelector(':scope > [role=button] .faceplate, :scope > [role=button] .far-face')??g?.querySelector(':scope > [role=button]');if(!host||!f)return selBox0;const o=host.getBoundingClientRect(),r=f.getBoundingClientRect();if(!r.width)return selBox0;
   return [Math.min(selBox0[0],r.left-o.left-4),Math.min(selBox0[1],r.top-o.top-22*k),Math.max(selBox0[2],r.right-o.left+4),Math.max(selBox0[3],r.bottom-o.top+4)];})();
  /* on a phone the tool rail lies across the top of the map: the toolbar goes below it, never under it */
  const topIn=(()=>{const r=mapW<=600?document.querySelector('main.builder .tool-rail')?.getBoundingClientRect():undefined,o=r&&diagram.current?.getBoundingClientRect();return r&&o&&r.width>r.height&&r.top<o.top+60?Math.max(8,r.bottom-o.top+6):8;})();
  const guideBox=(()=>{const c=document.querySelector('.scene > :is(.live-guide,.guide-pill)')?.getBoundingClientRect(),o=diagram.current?.getBoundingClientRect();return c&&o&&c.width?[c.left-o.left,c.top-o.top,c.right-o.left,c.bottom-o.top]:null;})(); /* the guide card decides only between spots that cover no device */
  const over=(cx:number,t:number,[x0,y0,x1,y1]:number[])=>Math.max(0,Math.min(x1,cx+tbW/2)-Math.max(x0,cx-tbW/2))*Math.max(0,Math.min(y1,t+tbH)-Math.max(y0,t));
  const cover=(cx:number,t:number)=>[...boxes,selBox].reduce((a,b)=>a+over(cx,t,b),0)+(guideBox?Math.min(1,over(cx,t,guideBox))*1.5:0)+(t<topIn||t+tbH>mapH-8?1e9:0);
  // candidates: above, below, then beside the device (right / left); first with the least overlap wins
  // above / below / beside the device, then the free corners of the visible map (short maps with the dock open)
  const cands:[number,number,boolean][]=[[clampX(sx),sy-h-60,false],[clampX(sx),sy+h+12,true],[clampX(sx+w2+tbW/2+14),sy-tbH/2,false],[clampX(sx-w2-tbW/2-14),sy-tbH/2,false],[lo,topIn+2,false],[hi,topIn+2,false],[lo,mapH-tbH-10,true],[hi,mapH-tbH-10,true]];
  const best=cands.map(c=>({c,v:cover(c[0],c[1])})).reduce((a,b)=>b.v<a.v-1?b:a),phoneCard=mapW<=600&&Boolean(document.querySelector('.scene > .live-guide.over-bar')),[cx0,y,below]=phoneCard?[clampX(mapW/2),mapH-tbH-10,true] as [number,number,boolean]/* the learner opened the guide: it stands above the toolbar */:best.c;
  if(sx>40&&sx<mapSize.w-40&&sy>-h&&sy<mapSize.h+h){const host=isHost(sel),many=ports(sel).length>2&&sel.kind!=='patch'&&!host;const ip=hasIp(sel.id);
   const B=(label:string,icon:string,run:()=>void,title?:string)=><button key={label} onClick={e=>{e.stopPropagation();run();}} title={title??label} aria-label={title??label}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon}/></svg><span>{label}</span></button>;
   selToolbar=<div ref={el=>{if(el){const w=el.offsetWidth;if(w&&Math.abs(w-selTbW.current)>4){selTbW.current=w;window.requestAnimationFrame(()=>setTbRemeasure(x=>x+1)); /* re-place with the real width (toolbars differ by device kind) */}}}} className={`sel-toolbar${tbHold?' is-held':''}${below?' below':''}${hoverDev&&hoverDev!==sel.id?' dim':''}`} style={{left:cx0,top:y}} role="toolbar" aria-label={`${sel.name} quick actions`} onPointerDown={e=>e.stopPropagation()}>
    {B(hasFacilityPanel(sel)?'Facility':'Configure','M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',()=>{revealInspector();setFocus({kind:'device',id:sel.id});setLiveOpen(false);setInspTab('config');},hasFacilityPanel(sel)?`Facility panel for ${sel.name} (setpoints, monitoring, supply, alarms)`:`Configure ${sel.name}`)}
    {!noNetCfg(sel)&&(host?B('Desktop','M3 5h18v11H3zM8 20h8M12 16v4',()=>{revealInspector();setFocus({kind:'device',id:sel.id});setLiveOpen(false);setInspTab('desktop');},'Open the desktop (IP settings, command prompt, browser)'):B('CLI','M4 6l5 5-5 5M11 17h9',()=>openCLI(sel.id),`Open ${sel.name} CLI`))}
    {sel.kind==='server'&&!noNetCfg(sel)&&B('Services','M4 5h16v4H4zM4 11h16v4H4zM4 17h16v3H4zM7 7h.01M7 13h.01',()=>{revealInspector();setFocus({kind:'device',id:sel.id});setLiveOpen(false);setInspTab('config');setSvcNonce(n=>n+1);},'Open the server services (HTTP, DHCP, DNS, TFTP/FTP, AAA, e-mail…)')}
    {B('Connect','M7 7h4v4H7zM13 13h4v4h-4zM11 9h2a2 2 0 0 1 2 2v2',()=>{setAutoCable(null);note(`Automatic cable: click a port on ${sel.name} (or any device), then the far-end port — the right cable and optics are chosen for you.`);},'Connect a cable (automatic type)')}
    {many&&B('Ports','M4 8h4v4H4zM10 8h4v4h-4zM16 8h4v4h-4zM4 14h16',()=>bulkSelect(sel.id,'free'),'Configure several ports at once')}
    {ip&&B('Layers','M4 5h16v3H4zM4 10.5h16v3H4zM4 16h16v3H4z',()=>setOsiOpen({from:sel.id}),'OSI layers from this device')}
    {B('Health','M12 21s-7-4.5-9.5-9A5 5 0 0 1 12 6a5 5 0 0 1 9.5 6C19 16.5 12 21 12 21z',()=>{setAssistTab('health');setPlannerOpen(true);},'Health check')}
   </div>;}}
 useEffect(()=>{const tm=window.setTimeout(()=>{const dev=focus?('id' in focus?focus.id:focus.device):pick||undefined;saveUi({at:Date.now(),device:dev,port:focus?.kind==='port'?focus.port:undefined,tab:liveOpen||(cliBottom&&dockShown&&dockTab==='console'&&cliDevId===dev)?'cli':inspTab==='facility'?'physical':inspTab,view,lastAction:notice});},800);return()=>window.clearTimeout(tm);},[focus,pick,liveOpen,inspTab,view,notice]);
 useEffect(()=>{if(!welcome)return;const f=(e:PointerEvent)=>{if(!(e.target instanceof Element&&e.target.closest('.welcome-back')))setWelcome(null);};window.addEventListener('pointerdown',f,true);return()=>window.removeEventListener('pointerdown',f,true);},[welcome]);
 useEffect(()=>{setTeach(t0=>t0&&focus?t0:null);},[focus&&('id' in focus?focus.id:focus.device)]);
 const tryTeach=()=>{if(!teach)return;const m=teach.card.tryNext?.match(/ping\s+(\S+?)\s+from\s+([\w.-]+)/i);setTeach(null);if(!m){note(teach.card.tryNext??'');return;}const dv=board.devices.find(d=>d.name.toLowerCase()===m[2].toLowerCase());if(!dv){note(teach.card.tryNext??'');return;}if(isHost(dv)){const r=hostCommand(board,rt,dv.id,`ping ${m[1].replace(/[.,]$/,'')}`);update(r.board,`${dv.name}: ping ${m[1]} → ${r.output.split('\n').filter(Boolean).slice(-2).join(' ')}`);}else runCommands({device:dv.id,lines:[`ping ${m[1].replace(/[.,]$/,'')}`]});};
 /* v40: the guided first run watches what the learner actually does; the ladder is the persistent next step */
 // the header's Learn ▾ and Project Studio open Learning Path / Skill Drills / Protocol Lab / Academy / Handbook / Procedures synchronously
 const applyLearnTarget=useRef<(t:LearnScreenTarget)=>void>(()=>{});
 applyLearnTarget.current=(t:LearnScreenTarget)=>{
  if(t.kind==='procedures'){openProcedures(t.procId);return;}
  if(t.kind==='builds'){ensureNetView();setLearnHost(null);setBootcampOpen(false);setHowtoOpen(true);return;}
  if(t.kind==='bootcamp'){ensureNetView();setLearnHost(null);setHowtoOpen(false);if(t.trackId){startBootcampTrack(t.trackId,t.moduleIdx??0);return;}setBootcampOpen(true);return;}
  if(t.kind==='liveops'){ensureNetView();setLearnHost(null);setHowtoOpen(false);setBootcampOpen(false);setLiveImportTab(t.tab??'cli');return;}
  ensureNetView();
  if(t.kind==='exercise'){const ex=findEx(t.id);if(ex)startExercise(ex);return;}
  if(t.kind==='dayone'){openLadderItem({id:`dayone:${t.lessonId}`,kind:'dayone',ref:t.lessonId,title:t.title});return;}
  if(t.kind==='howto'){startHowTo(t.scenarioId as ScenarioId);return;}
  if(t.kind==='mission'){startMission(t.missionId,t.title);return;}
  if(t.kind==='handbook'){setHbCard(t.card);setLearnHost('handbook');return;}
  if(t.kind==='protolab'){setLearnHost('protolab',t.scenario);return;}
  if(t.kind==='drills'){setLearnHost('drills',t.deck);return;}
  if(t.kind==='coach'){setLearnHost('coach',t.tab??'ask',t.query);return;}
  if(t.kind==='academy'){setLearnHost('academy',t.ticketId);return;}
  setLearnHost(t.kind);
 };
 useEffect(()=>{
  const queued=consumeLearnScreen();if(queued)applyLearnTarget.current(queued);
  const off=subscribeLearnScreen(t=>applyLearnTarget.current(t));
  const f=(e:Event)=>{const d=(e as CustomEvent<string>).detail;if(d==='path'||d==='protolab'||d==='academy'||d==='handbook'||d==='drills'||d==='coach')setLearnHost(d);};
  window.addEventListener('atlas:learn-open',f);
  return()=>{off();window.removeEventListener('atlas:learn-open',f);};
 },[]);
 // more of the app unlocks as the learner climbs learn's ladder (Day one → more tools; small business → everything)
 useEffect(()=>{syncTier(ladderDone(progress as LearnProgress),DAY_ONE.length);},[progress,ob.firstRun?.done]);
 // the start screen's "I'm new" door opens Day one, lesson 1, in the guide panel
 useEffect(()=>{if(ob.pending!=='dayone')return;clearPending();window.setTimeout(()=>openLadderItem({id:'dayone:'+DAY_ONE[0].id,kind:'dayone',ref:DAY_ONE[0].id,title:DAY_ONE[0].title}),60);},[ob.pending]); // eslint-disable-line react-hooks/exhaustive-deps
 /* v41 Check my setup: placement (results in the guide panel when a guide is open, else a docked panel), path on the map */
 const cableAtPort=(dev:string,port?:string)=>port?board.cables.find(c=>(c.a.device===dev&&c.a.port===port)||(c.b.device===dev&&c.b.port===port))?.id:undefined;
 const checkHost:CheckHost={
  onShow:(d,f)=>{const cs:string[]=[];for(const h of d.path??[])for(const p of [h.inPort,h.outPort]){const c=cableAtPort(h.device,p);if(c&&!cs.includes(c))cs.push(c);}
   let fail=f?.hop?cableAtPort(f.hop.device,f.hop.inPort)??cableAtPort(f.hop.device,f.hop.outPort):undefined;
   if(!fail&&f)for(const t of f.targets){const tt=t as {kind:string;deviceId?:string;slot?:string};if(tt.kind==='port'&&tt.deviceId){fail=cableAtPort(tt.deviceId,tt.slot);if(fail)break;}}
   if(fail&&!cs.includes(fail))cs.push(fail);
   setHighlight(cs.filter(c=>c!==fail));setHops(cs.map(c=>{const cb=board.cables.find(x=>x.id===c)!;return {cable:c,from:cb.a.device,to:cb.b.device,frame:'',detail:c===fail?(f?.title??''):'',ok:c!==fail};}));
   // show the whole checked path (fit the map), then ring the first cause's device / port on whichever view is up
   const t=f?.targets[0] as {kind?:string;deviceId?:string;slot?:string}|undefined;
   if(show2D&&!diagramShown)fitRef.current();
   window.setTimeout(()=>{const sel=t?.deviceId?(t.kind==='port'&&t.slot?`[data-port="${t.deviceId}:${t.slot}"]`:`[data-device="${t.deviceId}"]`):'';
    const el=(sel&&document.querySelector(diagramShown?`svg.diagram-svg [data-dev="${t!.deviceId}"]`:sel))||(sel&&document.querySelector(`[data-device="${t!.deviceId}"]`));
    if(el)ringElement(el,f?.title??'Here',7000);else if(t)void showTarget(t as never,guideHosts);},show2D&&!diagramShown?340:30);},
  onClearShow:()=>{setHighlight([]);setHops([]);clearRing();},
  onTypeIt:(device,lines)=>guideTypeCli(device,lines),
  onDoIt:(b,msg)=>update(b,msg),
  onGoals:g=>{const nb={...board};if(g&&g.length)nb.goals=g as NonNullable<Board['goals']>;else delete nb.goals;update(nb,g&&g.length?`Expectations: ${g.length} (Check my setup checks these).`:'Expectations cleared — Check my setup infers them again.');setCheckToken(t=>t+1);}};
 keysRef.current.check=openCheck;
 const checkEl=checkOpen&&!chassisOpen?<CheckPanel board={board} rt={rt} level={level} host={checkHost} runToken={checkToken} compact={Boolean(typedHow||buildHow)} onClose={()=>{setCheckOpen(false);checkHost.onClearShow();}}/>:null;
 const frCtx:FirstRunCtx={devices:board.devices.filter(d=>d.kind!=='patch'&&d.kind!=='power').length,endpoints:board.devices.filter(d=>isHost(d)&&d.kind!=='ap').length,cables:board.cables.length,configOpen:Boolean(focusCard&&(inspTab==='config'||liveOpen))||(cliFocus>0&&dockShown&&dockTab==='console'),pinged:pingedOk,trayOpen,addressed:board.devices.filter(d=>isHost(d)&&d.kind!=='ap'&&hostAddressOf(d).ip).length};
 const firstRunCoach=view==='network'&&!chassisOpen&&!worldMode&&ob.firstRun&&!ob.firstRun.done?<FirstRunCoach ctx={frCtx} onAssist={firstRunAssist}/>:null;
 /* v43: the Academy's XP / level / streak / badges and the journal + drills, on the learning path card */
 const acad=(progress as LearnProgress&{learn?:{academy?:AcademyProgress}}).learn?.academy;
 const academyStrip=(()=>{const a=acad??emptyAcademy(),lv=levelOf(a.xp),due=dueDrills(a).length;
  return <section className="acad-strip" aria-label="Troubleshooting Academy progress">
   <div className="as-level"><b>{lv.title}</b><small>Level {lv.n} · {a.xp} XP{lv.next?` · ${lv.next.xp-a.xp} to ${lv.next.title}`:''}</small>{lv.next&&<progress max={lv.next.xp-LEVELS[lv.n-1].xp} value={a.xp-LEVELS[lv.n-1].xp}/>}</div>
   <div className="as-stats"><span title="Days in a row">🔥 {a.streak.days}-day streak</span><span>{a.runs.length} ticket{a.runs.length===1?'':'s'}</span><span>{a.badges.length} badge{a.badges.length===1?'':'s'}</span></div>
   {a.badges.length>0&&<div className="as-badges">{a.badges.map(b=><span key={b} className="as-badge" title={BADGES[b]?.how}>{BADGES[b]?.title??b}</span>)}</div>}
   <div className="as-actions"><button type="button" className="primary" onClick={()=>setLearnHost('academy')}>{a.runs.length?`Next ticket: ${nextTicket(a).title}`:'Start the Troubleshooting Academy'}</button>
    <button type="button" onClick={()=>setLearnHost('academy')}>Journal{a.journal.length?` (${a.journal.length})`:''} &amp; drills{due?` · ${due} due`:''}</button></div>
  </section>;})();
 /* v42/v43: the selection bar — 2D map / rack / Diagram, and in 3D for hardware's box select (shared `multi`) & selected cables */
 const selBar=(threeD:boolean)=>{
  const singleCab=!multi.length&&selCables.length===1?board.cables.find(x=>x.id===selCables[0]):undefined;
  const armedBar=heldOptic&&!opticDragging&&!opticsTray?<div className={`align-bar cable-armed-bar${threeD?' sel-bar-3d':''}`} role="status" aria-label="Held module"><span className="sb-count"><b>{moduleName(heldOptic)}</b> · click a cage</span><button type="button" onClick={()=>{setHeldOptic(null);note('Module put back in the tray.');}}>Put down (Esc)</button></div>
   :(pendingCable||autoCable!==undefined)&&!cableGhost&&!(threeD&&pendingCable)&&<div className={`align-bar cable-armed-bar${threeD?' sel-bar-3d':''}`} role="status" aria-label="Held cable">
   <span className="sb-count"><b>{pendingCable?CABLE_TYPES[pendingCable.type].label:'Automatic cable'}</b>{pendingCable?.from?` · from ${endpointLabel(board,pendingCable.from)} — click far port/device`:autoCable?` · from ${endpointLabel(board,autoCable)} — click far port/device`:' · click a port or device'}</span>
   {pendingCable&&!isServiceCable(pendingCable.type)&&!/^cat|serial|stack/.test(pendingCable.type)&&<FitModeSwitch compact/>}
   <button type="button" onClick={()=>cancelHeldCable()}>Put down (Esc)</button>
  </div>;
  const suppress3dBar=threeD&&Boolean(pinCable)&&!multi.length&&selCables.length===1&&selCables[0]===pinCable!.id;
  return armedBar||(!suppress3dBar&&(multi.length>1||selCables.length>0)&&(threeD||view==='network'||view==='dc')&&<div className={`align-bar sel-bar${threeD?' sel-bar-3d':''}`} role="toolbar" aria-label={singleCab?'Manage selected cable':'Arrange selection'}>
    {singleCab?<>
     <span className="sb-count"><b>{cableTitle(singleCab)}</b> <small>· {endpointLabel(board,singleCab.a)} ↔ {endpointLabel(board,singleCab.b)} · {carrier(board,singleCab)?'Up':'Down'}</small></span>
     <span className="sb-group" role="group" aria-label="Cable actions">
      <button type="button" onClick={()=>{setChosenCable(singleCab.id);setStep('inspect');}}>Inspect</button>
      <button type="button" onClick={()=>openInstrument(singleCab.media==='fiber'?'otdr':'certifier',singleCab.id)}>Test</button>
      <button type="button" onClick={()=>setExplain({kind:'cable',id:singleCab.id})}>Explain</button>
     </span>
    </>:<>
     <span className="sb-count"><b>{multi.length||selCables.length}</b> {multi.length?'selected':`cable${selCables.length===1?'':'s'}`}{multi.length&&selCables.length?<> <small>· {selCables.length} cable{selCables.length===1?'':'s'}</small></>:null}</span>
     {multi.length>1&&<span className="sb-hint">{threeD?'Drag one on the bench to move all':'Drag one to move all'}</span>}
     {!threeD&&view==='network'&&!diagramShown&&multi.length>1&&<span className="sb-group" role="group" aria-label="Align"><button onClick={()=>alignSelection('top')} title="Align tops">Align tops</button><button onClick={()=>alignSelection('middle')} title="Put on one row">Same row</button><button onClick={()=>alignSelection('left')} title="Align left edges">Align left</button><button onClick={()=>alignSelection('distribute')} title="Even spacing left to right">Distribute</button></span>}
     {view==='network'&&(threeD||!diagramShown)&&multi.length>0&&<span className="sb-group" role="group" aria-label="Edit"><button onClick={()=>duplicateSelection(multi)} title="Duplicate (Ctrl+D)">Duplicate</button><button onClick={()=>copySelection(multi)} title="Copy (Ctrl+C)">Copy</button><button onClick={pasteClip} disabled={!clip.current} title="Paste (Ctrl+V)">Paste</button></span>}
     {multi.length>0&&(board.sites?.length??0)>0&&<select className="sb-site" aria-label="Assign selection to building" value="" onChange={e=>{const v=e.target.value;if(!v)return;const target=v==='__none__'?null:v;let nb=board,n=0;for(const id of multi){const r=assignDeviceByDrop(nb,id,target);if(r.changed){nb=r.board;n++;}for(const ch of nb.devices)if(ch.stackOn&&stackRoot(nb,ch).id===id){const rc=assignDeviceByDrop(nb,ch.id,target);if(rc.changed)nb=rc.board;}}if(n)update(nb,target?`Assigned ${n} device${n===1?'':'s'} to ${board.sites?.find(s=>s.id===target)?.name} (synced to World).`:`Removed ${n} device${n===1?'':'s'} from their building.`);}}><option value="">Building…</option>{board.sites!.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}<option value="__none__">Remove from building</option></select>}
    </>}
    <button className="sb-del" onClick={()=>removeSelection(multi,selCables)} title="Delete (Del / Backspace) — Undo with Ctrl+Z">Delete</button>
    <button onClick={()=>{setMulti([]);setSelCables([]);setPinCable(null);}} aria-label="Clear selection" title="Clear selection (Esc)">×</button>
   </div>);
 };
 const ladderCard=view==='network'&&!chassisOpen&&!worldMode&&!careerOpen&&!howtoOpen&&!learnHost&&!typedHow&&!buildHow?<NextStepPill progress={progress as LearnProgress} onOpen={openLadderItem} onPath={()=>setLearnHost('path')}/>:null;
 const welcomeCard=welcome&&board.devices.length>0&&!chassisOpen&&level!=='expert'?(()=>{const ex=exState?findEx(exState.id):undefined;const pr=ex?progress.exercises[ex.id]:undefined;let rec:{exercise:string;reason:string}|undefined;try{rec=recommend(progress)[0];}catch{rec=undefined;}const recEx=rec?findEx(rec.exercise):undefined;
  return <WelcomeBack board={board} mem={welcome} exercise={ex&&!pr?.completedAt?{title:ex.title,done:Math.round((pr?.best??0)*ex.tasks.length),total:ex.tasks.length}:undefined} next={recEx&&!ex?{title:recEx.title,why:rec!.reason}:undefined}
   onDismiss={()=>setWelcome(null)}
   onResume={()=>{const m=welcome;setWelcome(null);if(!m.device||!at(board,m.device))return;select(m.device);setFocus(m.port?{kind:'port',device:m.device,port:m.port}:{kind:'device',id:m.device});if(m.tab==='cli'){if(cliBottom){setFocus(null);showCli(m.device);}else setLiveOpen(true);}else{setLiveOpen(false);if(m.tab)setInspTab(m.tab);}window.setTimeout(()=>fitRef.current(),0);}}
   onExercise={()=>{setWelcome(null);openExercisePanel();}}
   onNext={()=>{setWelcome(null);if(recEx)startExercise(recEx);}}/>;})():null;
 // One guidance surface at a time: first-use coach mark > teaching message > Live guide.
 const guide=!chassisOpen&&!floorMode&&!buildGuide&&!careerOpen&&learnHost!=='academy'&&!missionRef&&!(calm&&!board.devices.length&&view==='network')&&/* calm: the empty state already says it *//* v43: no live hints that give the ticket away */!dndCoach&&!teach&&!swapJob&&!walk&&portSel.length<2&&!(focus&&!(exState&&guideOpen)&&level!=='expert'&&allAdvice.some(a=>a.target.device===('id' in focus?focus.id:focus.device)&&!adviceDone.has(a.id)))&&!(quiet&&!pendingCable)&&<GuidePanel tight={dockShown&&dockMode==='docked'||!desk&&Boolean(pick)} phoneBar={!desk&&Boolean(pick)} wanted={guideWanted} onMoved={()=>setTbRemeasure(x=>x+1)} s={suggestion} armed={pendingCable?`Holding ${CABLE_TYPES[pendingCable.type].label}${pendingCable.from?` from ${endpointLabel(board,pendingCable.from)}`:''}`:undefined} onAction={runAction} onRun={runCommands} onCancelCable={()=>{setPendingCable(null);setCablePt(null);}}/>;
 /* v50/51: the device identity header — the Configure panel's top, and on its own wherever a device is selected without the panel (Data Center) */
 const devHeader=(dv:Device)=>{
  const idRole=deviceRole(dv,board),idStyle=ROLE_STYLE[idRole as Role],idModel=(()=>{try{return deviceModelLabel(dv);}catch{return '';}})();
  const idSite=dv.site?board.sites?.find(x=>x.id===dv.site):undefined,idZone=(dv as Device&{zone?:string}).zone;
  const idIp=(()=>{const n=dv.net;if(n?.mgmt?.ip)return n.mgmt.ip;const svi=Object.values(n?.svis??{}).find(v=>v.ip);if(svi?.ip)return svi.ip;try{const h=hostAddressOf(dv);if(h.ip)return h.ip;}catch{/* */}return undefined;})();
  const idState=!deviceOnline(dv)?'down':(!noNetCfg(dv)&&!isHost(dv)&&!dv.net)?'unconfigured':'up';
  return <header className="di-head" key={dv.id}><button type="button" className="di-id" title="Focus and highlight this device on the map" aria-label={`${dv.name}: show it on the map`} onClick={()=>focusDeviceWithBeacon(dv.id)}>
    <span className="di-icon" aria-hidden="true" style={{background:idStyle?.color}}><svg viewBox="-9 -9 18 18" width="22" height="22"><g transform="translate(-6.5 -6.5) scale(.54)"><path d={idStyle?.icon} fill="none" stroke={idStyle?.ink??'#fff'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></g></svg></span>
    <span className="di-text"><strong className="di-name">{dv.name}<i className={`di-dot ${idState}`} title={idState==='up'?'Up':idState==='down'?'Down / powered off':'Not configured yet'} aria-label={idState==='up'?'up':idState==='down'?'down':'not configured'}/></strong>
     <span className="di-model">{[idModel,idStyle?.label].filter(Boolean).join(' · ')}</span>
     {(idSite||idIp)&&<span className="di-meta">{idSite?<span>{idSite.name}{idZone?` · ${idZone}`:''}</span>:null}{idIp?<span className="mono">{idIp}</span>:null}</span>}</span></button></header>;};
 /** what a ping or trace typed in a CLI, or run by a Desktop app, adds to the PDU list (the same for the panel on the right and the one at the bottom) */
 const cliEvents=(dv:Device)=>(ev:SimEvent[],line:string)=>{const m=line.match(/(?:ping|traceroute|tracert)\s+(\S+)/i);const dst=m?deviceByAddr(m[1],ev)?.id:undefined;recordTraffic(dv.id,dst??dv.id,/trace/i.test(line)?'TRACE':'ICMP',{events:ev,ok:ev.some(e=>e.action==='reply'||e.action==='receive'&&/reply/i.test(e.summary)),output:[]});};
 const hostEvents=(dv:Device)=>(ev:SimEvent[],label:string,meta?:import('./ui/SimPanel.tsx').AppMeta)=>{
       // v34 (P0-2): desktop apps say who they talked to and how it ended — never "PC1 → PC1: Successful"
       if(meta?.app){const dstId=(meta.dst?deviceByAddr(meta.dst,ev)?.id:undefined)??meta.dst??dv.id;
        const why=meta.ok?'':(meta.summary||ev.find(e=>e.action==='drop')?.reason||'no response');recordTraffic(dv.id,dstId,meta.app,{events:ev,ok:Boolean(meta.ok),output:[]},meta.summary);
        note(`${meta.app} ${dv.name} → ${at(board,dstId)?.name??meta.dst}: ${meta.ok?'Successful':'Failed'}${why?` — ${why}`:''}`);return;}
       const m=label.match(/(?:ping|traceroute|tracert|tracepath)\s+(\S+)/i),dst=m?deviceByAddr(m[1],ev)?.id??m[1]:dv.id;
       recordTraffic(dv.id,dst,label.includes('DHCP')?'DHCP':/trac/i.test(label)?'TRACE':'ICMP',{events:ev,ok:ev.some(e=>/reply|ack/i.test(e.summary)&&e.action!=='drop'),output:[]});};
 if(focus&&focusDevice&&!chassisOpen){
  const patchFocus=(delta:Partial<Device>,msg:string)=>patch(focusDevice.id,delta,msg);
  const devCli=(()=>{try{return cliAccess(focusDevice);}catch{return 'cli';}})();
  const cliOK=!noNetCfg(focusDevice)&&devCli!=='none',cli=liveOpen&&cliOK&&!cliBottom;
  // Facility gear (rack PDUs, power/BBU shelves) and passive patch gear get a Facility tab instead of Config/CLI.
  const facility=hasFacilityPanel(focusDevice)||focusDevice.kind==='patch';
  const tab=inspTab==='desktop'&&!isHost(focusDevice)?'physical':inspTab==='config'&&noNetCfg(focusDevice)?(facility?'facility':'physical'):inspTab==='facility'&&!facility?'physical':inspTab;
  const setNet=(net:NetConfig,cmds:string[]|string)=>patch(focusDevice.id,{net},Array.isArray(cmds)?`${focusDevice.name}: ${cmds.filter(c=>!c.startsWith(' ')&&!/^(Destination|Building|\[OK)/.test(c)).slice(-1)[0]??'configuration updated'}`:cmds);
  /* v50: which device this is — always visible at the top of the panel (sticky), in the selection colour; click to find it on the map */
  const idCard=devHeader(focusDevice);
  focusCard=<section className={`dock-inspector${cli?' is-cli':!desk&&tab==='desktop'/* whatever was selected, the PC or one of its ports: the Desktop is what shows */?' is-sheet':''}`} role="dialog" aria-modal="false" aria-label={`${cli?'Device CLI':focus.kind==='port'?'Port settings':'Device settings'} — ${focusDevice.name}`}>
   {idCard}
   <div className="inspector-bar" role="tablist" aria-label="Inspector views">
    <button role="tab" aria-selected={!cli&&tab==='physical'} onClick={()=>{setLiveOpen(false);setInspTab('physical');}}>Physical</button>
    {!noNetCfg(focusDevice)&&<button role="tab" aria-selected={!cli&&tab==='config'} onClick={()=>{setLiveOpen(false);setInspTab('config');}}>Config</button>}
    {facility&&<button role="tab" aria-selected={!cli&&tab==='facility'} onClick={()=>{setLiveOpen(false);setInspTab('facility');}}>{focusDevice.kind==='patch'?'Fiber map':'Facility'}</button>}
    {cliOK&&!hasFacilityPanel(focusDevice)&&(!isHost(focusDevice)||devCli==='cli')&&<button role="tab" aria-selected={cli} onClick={()=>{if(cliBottom)showCli(focusDevice.id);else setLiveOpen(true);}} title={cliBottom?`Open the CLI of ${focusDevice.name} at the bottom of the screen`:devCli==='webui'?'Managed through its web interface — status only':devCli==='controller'?'Controller/cloud-managed — status shell only':`CLI — ${focusDevice.name}`}>{devCli==='webui'?'Status':devCli==='controller'?'Shell':'CLI'}<span className="di-tab-dev"> — {focusDevice.name}</span></button>}
    {isHost(focusDevice)&&focusDevice.kind!=='ap'&&<button role="tab" aria-selected={!cli&&tab==='desktop'} onClick={()=>{setLiveOpen(false);setInspTab('desktop');}}>Desktop</button>}
    <button className="ghost insp-sec" onClick={()=>showChassis(focusDevice.id)} title="360° view of the hardware">360°</button>
    <button className="ghost insp-sec" onClick={()=>focusDeviceWithBeacon(focusDevice.id)} title="Zoom & highlight device (F)" aria-label="Zoom to device">Zoom</button>
    <button className="ghost insp-sec" aria-pressed={wideDock} onClick={()=>setWideDock(w=>!w)} title="Widen the inspector (more room for the CLI)" aria-label="Widen inspector"><span aria-hidden="true">⇔</span> Wider</button>
    <span className="inspector-spacer"/>
    <button className="inspector-close" aria-label="Close inspector" onClick={()=>{setFocus(null);setLiveOpen(false);if(!desk)setTools(false);/* a phone goes back to the map, not to a tools panel that leaves it a strip */}}>Done</button>
   </div>
   {/* v44: the device's site (building) in the World, with a picker to move it — same API as the World device card (assignToSite) */}
   {board.sites?.length?(()=>{const st=board.sites!.find(x=>x.id===focusDevice.site);const zones=(st?.zones??[]).filter(z=>z.kind!=='yard');
    return <div className="insp-site" role="group" aria-label="Site"><label><span>Site</span><select aria-label="Site" value={focusDevice.site??''} onChange={e=>{const v=e.target.value||null;update(assignToSite(board,[focusDevice.id],v),v?`${focusDevice.name} moved to ${board.sites!.find(x=>x.id===v)?.name??'site'}.`:`${focusDevice.name} is no longer in a site.`);}}>
      <option value="">— Not in a site —</option>{board.sites!.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
     {st&&zones.length>0&&<label><span>Room</span><select aria-label="Room" value={focusDevice.zone??''} onChange={e=>update(assignToSite(board,[focusDevice.id],st.id,e.target.value||undefined),`${focusDevice.name} → ${st.name}${e.target.value?` · ${zones.find(z=>z.id===e.target.value)?.name??''}`:''}.`)}><option value="">Any room</option>{zones.map(z=><option key={z.id} value={z.id}>{z.name}</option>)}</select></label>}
     {st&&<button type="button" className="ghost" title="Show this site in the 3D city" onClick={()=>onNavigate?.('world')}>Show in World</button>}</div>;})():null}
   {!board.liveOps&&<div className="insp-protip"><ProTip compact ctx={{where:'inspector',kind:focusDevice.kind,model:focusDevice.modelKey??'',topic:`${focusDevice.kind} ${focusDevice.name}`}}/></div>}
   {!cli&&!board.liveOps&&<ExamQuickCard board={board} device={focusDevice} onOpenExamCenter={()=>{onNavigate?onNavigate('exams'):(location.hash='exams');}}/>}
   {!board.liveOps&&<div className={`insp-why${whyAll?' all':''}`}><WhyChips level={level} items={focus?.kind==='port'?whyForPort(board,focusDevice.id,focus.port,level):whyForDevice(board,focusDevice,level)}/><button type="button" className="why-more" onClick={()=>setWhyAll(v=>!v)} aria-expanded={whyAll}>{whyAll?'Fewer':'More whys'}</button></div>}
   {(()=>{let n=0;try{n=noNetCfg(focusDevice)||isHost(focusDevice)?0:unsavedCount(focusDevice);}catch{n=0;}return n>0?<div className="unsaved-bar" role="region" aria-label="Unsaved changes"><span>● {n} unsaved change{n===1?'':'s'} — lost if {focusDevice.name} reloads</span><button onClick={()=>setDiffFor(focusDevice.id)}>Review</button><button className="primary" onClick={()=>runCommands({device:focusDevice.id,lines:['end','write memory']})}>Save</button></div>:null;})()}
   {(()=>{const tips=[<Fragment key="adv">{!board.liveOps&&!(exState&&guideOpen)&&!buildGuide&&!swapJob&&!walk&&(()=>{const adv=allAdvice.filter(a=>a.target.device===focusDevice.id&&(focus.kind!=='port'||!a.target.port||a.target.port===focus.port)).sort((a,b)=>Number(focus.kind==='port'&&b.target.port===focus.port)-Number(focus.kind==='port'&&a.target.port===focus.port)||b.priority-a.priority);return adv.length?<NextStepCard board={board} advice={adv} level={level} dismissed={adviceDone} onDismiss={dismissAdvice}
     onApply={a=>{const msg=`${a.title}.${a.verify?` Check it: ${a.verify.command} on ${at(board,a.verify.device)?.name??''}.`:''}`;if(a.apply){update(a.apply(board),msg);return;}
      if((a as {hasApply?:boolean}).hasApply)engineJob(()=>engine.applyAdvice(a.id,{limit:80}),()=>latestBoard.current,2).then(r=>{if(r)update(r.value.board,msg);else note('The network changed — check the suggestion again.');});}}
     onCli={a=>{const c=a.cli?.[0];if(!c)return;if(isHost(at(board,c.device)!)){let bb=board;const outs:string[]=[];for(const l of c.lines){const r=hostCommand(bb,rt,c.device,l);bb=r.board;outs.push(r.output.split('\n')[0]);}update(bb,`${at(board,c.device)?.name}: ${c.lines.join('; ')} — ${outs.slice(-1)[0]??''}`);}else runCommands(c);}}
     onVerify={a=>{const v=a.verify;if(!v)return;const dv=at(board,v.device);if(!dv)return;if(isHost(dv)){const r=hostCommand(board,rt,v.device,v.command);update(r.board,`${dv.name}: ${v.command} → ${r.output.split('\n').filter(Boolean).slice(-2).join(' ')}`);}else runCommands({device:v.device,lines:[v.command]});}}
     onFocus={a=>{select(a.target.device);setFocus(a.target.port?{kind:'port',device:a.target.device,port:a.target.port}:{kind:'device',id:a.target.device});zoomToDevice(a.target.device);}}/>:null;})()}</Fragment>,<Fragment key="cap">{(()=>{const lim=(capacity?.limits??[]).filter(l=>l.device===focusDevice.id&&l.severity!=='info');return lim.length&&level!=='expert'?<div className="cap-inline" role="note"><b>{lim[0].severity==='critical'?'Limit':'Watch'}:</b> {lim[0].title}{lim[0].fix?<span> — {lim[0].fix}</span>:null}{lim[0].action?<button title={lim[0].action.cli.join('\n')} onClick={()=>update(applyCap(board,lim[0]),`${lim[0].action!.label}: ${lim[0].action!.cli.join(' · ')}`)}>{lim[0].action.label}</button>:null}{lim.length>1?<button onClick={()=>{setAssistTab('capacity');setPlannerOpen(true);}}>+{lim.length-1} more</button>:<button onClick={()=>{setAssistTab('capacity');setPlannerOpen(true);}}>Capacity</button>}</div>:null;})()}</Fragment>,<Fragment key="teach">{teach&&tab!=='config'&&<TeachingToast docked key={teach.n} card={teach.card} level={level} autoQuiz={teach.quiz} seed={teach.n} onClose={()=>setTeach(null)} onTry={tryTeach}/>}</Fragment>];
    // v33 (B7): on the CLI tab the advisory cards fold into one "tips" chip so the terminal gets the room
    if(!cli&&tab!=='config')return tips;return <details className="insp-tips"><summary>Tips &amp; next steps</summary>{tips}</details>;})()}
   <div className="inspector-body map-card">
    {cli?<LiveManageDrawer key={boardGen} board={board} device={focusDevice} onSelectDevice={id=>{select(id);setFocus({kind:'device',id});}} onUpdateBoard={update}
      onTraceResult={(links,nextHops,msg)=>{setHighlight(links);setHops(nextHops);setTraceMessage(msg);note(msg);}}
      onOpenChassis={()=>showChassis(focusDevice.id)} onDeleteDevice={id=>{setFocus(null);setLiveOpen(false);removeById(id);}} onClose={()=>setLiveOpen(false)} queued={cliQueue} onQueueConsumed={id=>setCliQueue(q=>q?.id===id?null:q)} pastePreset={pastePreset} onPastePresetConsumed={n=>setPastePreset(p=>p?.nonce===n?null:p)} rt={rt} onEvents={cliEvents(focusDevice)} onBottom={desk?()=>moveCli('bottom'):undefined}/>
    :tab==='config'&&isUnifi(focusDevice)&&!(focusDevice.kind==='ap'&&(unifiStandalone||!unifiGatewayOf(board,focusDevice)))?<div className="unifi-wrap"><p className="fine">{focusDevice.name} is managed by the UniFi Network application, like the real gear.</p><div className="cfg-row"><button type="button" className="primary" onClick={()=>setUnifiFor(focusDevice.id)}>Open UniFi Network</button>{focusDevice.kind==='ap'&&<button type="button" onClick={()=>setUnifiStandalone(true)}>Standalone AP settings</button>}</div></div>
    :tab==='facility'?<FacilityPanel board={board} device={focusDevice} onChange={(nb,m)=>update(nb,m)}/>
    :tab==='config'?<>{isUnifi(focusDevice)&&focusDevice.kind==='ap'&&<div className="unifi-wrap"><p className="fine">{unifiGatewayOf(board,focusDevice)?`Editing ${focusDevice.name} standalone settings.`:`${focusDevice.name} is in standalone AP mode (no UniFi gateway detected — configure Wi-Fi SSIDs below without swapping your router).`}</p>{unifiGatewayOf(board,focusDevice)&&<button type="button" onClick={()=>setUnifiStandalone(false)}>Back to UniFi Network</button>}</div>}<ConfigTab key={`${focusDevice.id}:${svcNonce}`} rt={rt} board={board} device={focusDevice} onNet={setNet} onPatch={patchFocus} note={note} initialPort={focus.kind==='port'?focus.port:undefined} onRunCli={lines=>runCommands({device:focusDevice.id,lines})}/></>
    :tab==='desktop'?<DesktopTab key={boardGen} board={board} device={focusDevice} rt={rt} onNet={(n,m)=>setNet(n,m)} onBoard={(b,m)=>update(b,m)} run={line=>hostCommand(board,rt,focusDevice.id,line)} onEvents={hostEvents(focusDevice)}/>
    :focus.kind==='device'?<><details className="anatomy-wrap ds-wrap"><summary>Datasheet — specs, limits &amp; licensed features</summary><DatasheetPanel board={board} device={focusDevice} rt={rt} catalog={Object.entries(SPECS).map(([k,v])=>({key:k,label:`${(v as {vendor?:string}).vendor??''} ${(v as {model?:string}).model??k}`.trim()})).sort((a,b)=>a.label.localeCompare(b.label))}/></details>{/^(fhd-|mpo-)/.test(focusDevice.modelKey??'')&&(()=>{const hw=(focusDevice.hw??{}) as {cassetteType?:'A'|'B'|'C';cassetteKind?:'pairwise'|'breakout-4xLC'|'breakout-8xLC'};const set=(d:Partial<typeof hw>,msg:string)=>patchFocus({hw:{...focusDevice.hw,...d} as Device['hw']},msg);
    /* a breakout cassette splits the port at the far end of its trunk: Automatic sets the mode there, Manual leaves it to the learner */
    const setKind=(cassetteKind:NonNullable<typeof hw.cassetteKind>,msg:string)=>{const nb={...board,devices:board.devices.map(x=>x.id===focusDevice.id?{...x,hw:{...x.hw,cassetteKind} as Device['hw']}:x)},r=getFitMode()==='manual'?{board:nb,what:[]}:withPanelModes(nb,focusDevice.id);update(r.board,[msg,...r.what.map(w=>w[0].toUpperCase()+w.slice(1)+'.')].join(' '));};
     return <div className="dnd-cassette" aria-label="Cassette settings"><b>Cassettes</b><label>Polarity type <select aria-label="Cassette type" value={hw.cassetteType??'B'} onChange={e=>set({cassetteType:e.target.value as 'A'|'B'|'C'},`${focusDevice.name}: cassettes set to Type ${e.target.value} (TIA-568.3). Both ends of a Method ${e.target.value} channel need matching trunk and cord polarity.`)}><option value="A">Type A (straight-through; pair with A-to-B cords one end)</option><option value="B">Type B (flipped; Method B, A-to-B cords both ends)</option><option value="C">Type C (pair-flipped)</option></select></label>
      <label>Cassette kind <select aria-label="Cassette kind" value={hw.cassetteKind??'pairwise'} onChange={e=>setKind(e.target.value as 'pairwise'|'breakout-4xLC'|'breakout-8xLC',`${focusDevice.name}: ${e.target.value==='pairwise'?'pairwise MPO → LC duplex cassettes':e.target.value==='breakout-4xLC'?'breakout cassettes: one 4-lane optic to 4 × LC duplex':'breakout cassettes: 8 lanes to 8 × LC duplex'}.`)}><option value="pairwise">Pairwise (MPO → 6 × LC duplex)</option><option value="breakout-4xLC">Breakout 4 × LC (SR4/DR4 lanes)</option><option value="breakout-8xLC">Breakout 8 × LC (SR8/DR8 lanes)</option></select></label></div>;})()}<details className="anatomy-wrap" open={anatomyOpen} onToggle={e=>setAnatomyOpen((e.target as HTMLDetailsElement).open)}><summary>Anatomy — every part, light and module</summary><AnatomyPanel board={board} device={focusDevice} booting={Boolean(booting[focusDevice.id])} onPatch={patchFocus} onBoard={(nb,msg)=>{const nd=at(nb,focusDevice.id);if(nd&&!swapJob&&swapFor(focusDevice,{hw:nd.hw},msg)){const job=swapRef.current;if(job&&job.part!=='module')job.commit=()=>update({...(boardRef.current??board),cables:nb.cables,devices:(boardRef.current??board).devices.map(x=>x.id===nd.id?{...x,hw:nd.hw}:x)},msg);return;}update(nb,msg);}}/></details><SetupChecklist view={guideView} board={board} device={focusDevice} onAction={runAction} onRun={runCommands} commands={deviceCommands(board,focusDevice)}/><DeviceCard board={board} device={focusDevice} onPatch={patchFocus} onPort={port=>{setConfigPort(port);setFocus({kind:'port',device:focusDevice.id,port});}} onClose={()=>setFocus(null)} onChassis={()=>showChassis(focusDevice.id)} onCLI={()=>setLiveOpen(true)} onDelete={()=>{setFocus(null);removeById(focusDevice.id);}}/></>
    :portSel.length>1&&focus.kind==='port'?<BulkPortPanel board={board} device={focusDevice} ports={portSel} onClear={()=>setPortSel([])} onSelect={w=>bulkSelect(focusDevice.id,w)} onRun={lines=>runCommands({device:focusDevice.id,lines})}/>
    :ports(focusDevice).includes(focus.port)?<PortCard board={board} device={focusDevice} port={focus.port} onPatch={patchFocus} onBoard={(next,msg)=>update(next,msg)} onBack={()=>setFocus({kind:'device',id:focusDevice.id})} onClose={()=>setFocus(null)} note={note} onExplain={e=>setExplain({kind:'port',e})} onModule={e=>openPicker({end:e})}/>:null}
    {!cli&&focus.kind==='port'&&suggestion.commands&&<details className="guide-cmd-toggle inspector-cmds" open><summary>Suggested commands for this port</summary><CommandBlock cmds={suggestion.commands} onRun={runCommands}/></details>}
   </div>
  </section>;
 }


 const statusBar=<>
    <div className="hud-status-bar v31-status">
     <div className={`notice hud-status${noticeStale?' stale':''}${noticeOpen?' open':''}${noticeToast?' fresh':''}${/^(Something just broke|Fault|Warning|No link|Doesn't fit|Can't|Cannot)/i.test(notice)?' warn':/\b(fail|error|invalid|not |no |could not|refused|blocked)/i.test(notice)?'':' ok'}`} role="status" title={notice} onClick={()=>setNoticeOpen(o=>!o)}>{notice}</div>
     {moveUndo&&!(undoBoard&&board===undoAfter.current)&&<button className="undo-btn undo-move" title="Put the device back (Ctrl+Z)" onClick={()=>{setMoveUndo(null);undo();}}>Undo move</button>}
     {undoBoard&&board===undoAfter.current&&<button className="undo-btn" title="Undo (Ctrl+Z)" onClick={()=>{setUndoBoard(null);undo();}}>{undoKind.current==='delete'?'Undo delete':'Restore previous workspace'}</button>} {/* v33 (B10): the button belongs to that delete only — any later change or an undo hides it */}
    </div>
 </>;
 live.current={connecting,view,multi,pick,toolMode,cam2d,board,pendingCable,autoCable,showChassis,typeInCli:id=>{if(!cliBottom||cliKindOf(at(board,id))==='none')return false;showCli(id);return true;},toolTap,selectOnCanvas,shift,removeById,point,onCtx,anchorFromDom,portTap,cablePortClick,routeDragStart,mapCableDrag,openLink,cordCarry,seatHeld};
 const farRef=useRef<number|undefined>(undefined),farTier=zoomTier(kScale,farRef.current,[.4]); /* was .45: a dozen devices fitted beside the docked tray land right there, so their ports were drawn or not by chance */farRef.current=farTier;
 // v36: the rack elevation gets a far tier too — at fit on big pods (GB300: ~0.25 px per mm) each device is one cached
 // silhouette with its linked jacks (≈4 nodes instead of ~200); faceplates, port targets and LEDs come back as you zoom in
 const dcFarRef=useRef<number|undefined>(undefined),dcFarTier=zoomTier(kScale,dcFarRef.current,[.34]); /* was .3: beside the docked tray the pod fits at .29, too close to the edge to ever switch, so 22,000 shapes were drawn at a size nobody can read */dcFarRef.current=dcFarTier;
 const farLod=(view==='network'&&farTier===0||view==='dc'&&dcFarTier===0&&board.devices.length>40&&!dcDrag&&!swapJob)&&!heldOptic&&!pendingCable;
 const labelDxRef=useRef(new Map<string,number>()),labelDyRef=useRef(new Map<string,number>()),[labelFix,setLabelFix]=useState(0),labelFixKey=useRef('');
 // v46: sideways slide of a device name (keeps it off cable drops)
 // v32: device-label placement. Greedy, by priority (network gear, then servers, then end devices; bigger first): a
 // name sits above its chassis unless that box hits another chassis or an already placed label, then below; if both
 // collide it is marked crowded (faded out, shown on hover/selection) — names never sit over jacks.
 const labelPlace=useMemo(()=>{const out=new Map<string,'top'|'bottom'|'crowded'>(),dxOut=new Map<string,number>(),dyOut=new Map<string,number>();if(view!=='network')return out;
  const sc=kq>1.5?1.5/kq:kq<.95?Math.min(lblCap,1/kq):1,fs=kq>1.5?11*1.5/kq:kq<.95?Math.min(lblCap*11,11/kq):11;
  const bodies=board.devices.flatMap(d=>{const [cx,cy]=nodeCoords(d),ps=panelSpec(d),bx=cx-ps.w/2+8,by=cy-ps.h/2-12,r=9*sc+2;
   // the role badge above each chassis' top-left corner is an obstacle too (QA37 HW-5: a label ran into PC-1's badge)
   return [{id:d.id,x0:cx-ps.w/2-2,x1:cx+ps.w/2+2,y0:cy-ps.h/2-2,y1:cy+ps.h/2+2},{id:d.id,x0:bx-r,x1:bx+r,y0:by-r,y1:by+r}];});
  const rank=(d:Device)=>d.kind==='router'||d.kind==='firewall'||d.kind==='switch'?0:d.kind==='server'||d.kind==='patch'?1:2;
  const placed:{x0:number;x1:number;y0:number;y1:number}[]=[];const hit=(b:{x0:number;x1:number;y0:number;y1:number},self:string)=>bodies.some(o=>o.id!==self&&b.x0<o.x1&&b.x1>o.x0&&b.y0<o.y1&&b.y1>o.y0)||placed.some(o=>b.x0<o.x1&&b.x1>o.x0&&b.y0<o.y1&&b.y1>o.y0);
  for(const d of [...board.devices].sort((a,b)=>rank(a)-rank(b)||panelSpec(b).w-panelSpec(a).w)){if(d.stackOn)continue;const [cx,cy]=nodeCoords(d),ps=panelSpec(d),w=20*sc+(d.name.length+8+((p=>p&&p!==d.name?p.length+3:0)(plannedNameOf(d))))*fs*.58,x0=cx-ps.w/2; /* v47: the planned-name tag widens the label */
   const top={x0,x1:x0+w,y0:cy-ps.h/2-8-fs,y1:cy-ps.h/2-6},bot={x0,x1:x0+w,y0:cy+ps.h/2+4,y1:cy+ps.h/2+8+fs};
   if(!hit(top,d.id)){placed.push(top);out.set(d.id,'top');}else if(!hit(bot,d.id)){placed.push(bot);out.set(d.id,'bottom');}else out.set(d.id,'crowded');}
  void dxOut;void dyOut;return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[board.devices,view,farLod,kq,lblCap]);
 const labelRaf=useRef(0);void labelFix;
 // v46: after layout, a device name that sits across a drawn cable run is slid (up/down a line, or sideways) to the nearest spot
 // that crosses no run and no other name — measured on the real SVG geometry, so it matches what you see
 useLayoutEffect(()=>{const svg=diagram.current;if(!svg||worldMode||view!=='network'||!show2D)return;
  const handoff=Boolean(siteFit.current?.view===view&&Date.now()<siteFit.current.until); /* v48: only the World → Builder arrival re-measures on zoom */
  const key=`${board.cables.map(c=>c.id).join(',')}|${board.devices.map(d=>`${d.id}:${Math.round(d.x)},${Math.round(d.y)}`).join(';')}|${Math.round(kq*100)}|${handoff?Math.round(cam2d.zoom*100):''}|${[...labelPlace.values()].join('')}`;if(labelFixKey.current===key)return; /* v48: re-measure when the map zoom changes too (the hand-off lands on a new zoom) */labelFixKey.current=key;
  if(kScale>1.5)return; /* zoomed in on a device: keep the overview's layout */
  /* v74: a big world has hundreds of names and runs on screen, over a second of measuring in one go. The pass works in short slices and lets the
     browser breathe in between; if the map moved meanwhile, its measurements are stale and it starts over. A normal board fits in one slice. */
  let live=true,finished=false,resume=0,until=0;const SLICE=30;
  const run=()=>{window.clearTimeout(resume);let pass=runPass(),worked=0;const probe=()=>{const r=svg.querySelector('text.dev-name[data-dev]')?.getBoundingClientRect();return r?`${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}`:'';};let from=probe();
   const step=()=>{if(!live)return;if(probe()!==from){pass=runPass();worked=0;from=probe();resume=window.setTimeout(()=>{if(probe()===from)step();else{from='';step();}},120);return;}
    const t0=performance.now();until=t0+SLICE;const done=pass.next().done;worked+=performance.now()-t0;
    if(!done){resume=window.setTimeout(step,0);return;}finished=true;const w=window as unknown as {__labelNudgeMs?:number[]};(w.__labelNudgeMs??=[]).push(Math.round(worked));if(w.__labelNudgeMs.length>20)w.__labelNudgeMs.shift();}; /* QA hook: how long each nudge pass took */
   step();};
  const late=()=>performance.now()>until;
  const runPass=function*():Generator<undefined,void>{const pts:number[][]=[];
   /* v48 perf: sample only the cable runs whose box touches a label's neighbourhood (a big board has hundreds of runs; each sample is a layout read) */
   const lblBoxes=[...svg.querySelectorAll<SVGTextElement>('text.dev-name[data-dev]:not(.is-crowded)')].map(t=>t.getBoundingClientRect()).filter(r=>r.width>0&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight /* on screen only */).map(r=>({l:r.left-r.width,r:r.right+r.width,t:r.top-3*r.height,b:r.bottom+3*r.height}));
   for(const p of svg.querySelectorAll<SVGPathElement>('.cable-route')){if(late())yield;const pr=p.getBoundingClientRect();if(!lblBoxes.some(q=>pr.left<q.r&&pr.right>q.l&&pr.top<q.b&&pr.bottom>q.t))continue;const m=p.getScreenCTM();if(!m)continue;const d=p.getAttribute('d')??'';let c=routeSamples.get(p);if(!c||c.d!==d){const n=p.getTotalLength?.()??0;if(!n)continue;const k=Math.min(160,Math.max(8,Math.round(n/10))); /* v48 perf: a sample every ~10 px is finer than a name's height; cached per route shape */const u:number[]=[];for(let i=0;i<=k;i++){const q=p.getPointAtLength(n*i/k);u.push(q.x,q.y);}c={d,u};routeSamples.set(p,c);}for(let i=0;i<c.u.length;i+=2){const x=c.u[i],y=c.u[i+1];pts.push([m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f]);}}
   const texts=[...svg.querySelectorAll<SVGTextElement>('text.dev-name[data-dev]')].filter(t=>getComputedStyle(t).display!=='none' /* v48: 'crowded' names are drawn too (with a halo) — nudge them like the rest */).filter(t=>{const r=t.getBoundingClientRect();return r.width>0&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight;}); /* v48: off-screen names keep their spot until they scroll into view */const rect=(t:SVGTextElement)=>t.getBoundingClientRect();
   const boxes=new Map(texts.map(t=>[t,rect(t)]));
   /* role badges and chassis faces are obstacles too: a name never slides onto them */
   /* v48: building outlines — their name plates are solid, their border line must not run through a name */
   const plates=[...svg.querySelectorAll<SVGGraphicsElement>('.site-plate')].map(e=>e.getBoundingClientRect()).filter(q=>q.width>0),hulls=[...svg.querySelectorAll<SVGPathElement>('[data-site-frame] > .site-hull')],hullInfo=hulls.map(h=>({h,r:h.getBoundingClientRect(),m:h.getScreenCTM()?.inverse()})); /* v49: site outlines are rounded hulls */
   const solidEls=[...svg.querySelectorAll<SVGGraphicsElement>('.role-badge,.advice-badge,.faceplate,.far-face')] /* v47: the advice bulb too */.map(e=>({e,r:e.getBoundingClientRect()})).filter(q=>q.r.width>0),solid=solidEls.map(q=>q.r);void solid;
   /* v48 QA P1-1 perf: every lookup below goes through a 48-px grid instead of scanning all points / names / chassis per candidate
      (a 2000-device world was O(names × candidates × everything) — seconds per edit) */
   type R4={left:number;right:number;top:number;bottom:number};const GS=48;
   const cellsOf=(q:R4)=>{const out:number[]=[];for(let gx=Math.floor(q.left/GS);gx<=Math.floor(q.right/GS);gx++)for(let gy=Math.floor(q.top/GS);gy<=Math.floor(q.bottom/GS);gy++)out.push(gx*131071+gy);return out;};
   const mkGrid=<T,>()=>{const m=new Map<number,T[]>();return {add(q:R4,v:T){for(const c of cellsOf(q)){const a=m.get(c);if(a)a.push(v);else m.set(c,[v]);}},near(q:R4){const out=new Set<T>();for(const c of cellsOf(q)){const a=m.get(c);if(a)for(const v of a)out.add(v);}return out;}};};
   const ptGrid=new Map<number,number[][]>();for(const pt of pts){const c=Math.floor(pt[0]/GS)*131071+Math.floor(pt[1]/GS);const a=ptGrid.get(c);if(a)a.push(pt);else ptGrid.set(c,[pt]);}
   const inside=(b:R4)=>{let n=0;for(const c of cellsOf(b)){const a=ptGrid.get(c);if(a)for(const [x,y] of a)if(x>b.left+1&&x<b.right-1&&y>b.top+1&&y<b.bottom-1)n++;}return n;};
   const solidGrid=mkGrid<{e:SVGGraphicsElement;r:DOMRect}>();for(const q of solidEls)solidGrid.add(q.r,q);
   const moves:[string,number,number][]=[]; /* applied together at the end: the offsets in the refs are the ones on screen, also when a pass is cut short */
   // v46 QA: offsets are ABSOLUTE from the plain spot (never accumulated across layouts) and bounded so the name stays on its own
   // device: at most one line further above/below, within the chassis' own width, and never nearer another device than its own
   const faces=[...svg.querySelectorAll<SVGGraphicsElement>('.faceplate,.far-face')].map(e=>({e,r:e.getBoundingClientRect()})).filter(q=>q.r.width>0);
   const faceGrid=mkGrid<{e:SVGGraphicsElement;r:DOMRect}>();for(const f of faces)faceGrid.add(f.r,f);
   const boxGrid=mkGrid<SVGTextElement>();for(const [tt,bb] of boxes)boxGrid.add(bb,tt);
   const pad=(q:R4,d:number):R4=>({left:q.left-d,right:q.right+d,top:q.top-d,bottom:q.bottom+d});
   const nameClash=(q:R4,self:SVGTextElement)=>{for(const o of boxGrid.near(q)){if(o===self)continue;const ob=boxes.get(o)!;if(q.left<ob.right&&q.right>ob.left&&q.top<ob.bottom&&q.bottom>ob.top)return true;}return false;};
   const gap=(q:{left:number;right:number;top:number;bottom:number},r:DOMRect)=>Math.hypot(Math.max(r.left-q.right,0,q.left-r.right),Math.max(r.top-q.bottom,0,q.top-r.bottom));
   for(const t of texts){if(late())yield;const b0=boxes.get(t)!;if(!b0.width)continue;const id=t.dataset.dev!,sc=t.getScreenCTM()?.a||1,lh=b0.height+2;
    const cx=(labelDxRef.current.get(id)??0)*sc,cy=(labelDyRef.current.get(id)??0)*sc,b={left:b0.left-cx,right:b0.right-cx,top:b0.top-cy,bottom:b0.bottom-cy};
    let g:Element|null=t.parentElement;while(g&&g!==svg&&!g.querySelector('.faceplate,.far-face'))g=g.parentElement;const ownEl=g&&g!==svg?g.querySelector('.faceplate,.far-face'):null,own=ownEl?.getBoundingClientRect();
    if(!own)continue; /* no chassis drawn for this name: leave it exactly where it is */
    const others=[...faceGrid.near(pad(b0,lh*3+(b0.right-b0.left)))].filter(f=>f.e!==ownEl).map(f=>f.r);
    const clashes=(q:typeof b)=>nameClash(q,t)||[...solidGrid.near(q)].some(({r:ob})=>q.left<ob.right-1&&q.right>ob.left+1&&q.top<ob.bottom-1&&q.bottom>ob.top+1);void clashes;
    const ovx=(q:{left:number;right:number},r:{left:number;right:number})=>Math.max(0,Math.min(q.right,r.right)-Math.max(q.left,r.left));
    /* attached: mostly over its own chassis, close to it, and no other device clearly nearer (or more under it) — neighbours touching side by side are fine */
    const attached=(q:typeof b)=>!own||(ovx(q,own)>=Math.min(own.width,q.right-q.left)*.35&&gap(q,own)<=lh*2.7&&others.every(r=>gap(q,r)+8>gap(q,own)||ovx(q,r)<ovx(q,own)));
    /* a name straddles an outline when some of its corners are inside the hull and some are not */
    /* v49 perf: only the hulls whose box reaches this name (56-site worlds), one inverse CTM per hull per pass */
    const onBorder=(q:typeof b)=>hullInfo.some(({h,r,m})=>{if(!m||q.right+3<r.left||q.left-3>r.right||q.bottom+3<r.top||q.top-3>r.bottom)return false;const ins=[[q.left-2,q.top-2],[q.right+2,q.top-2],[q.right+2,q.bottom+2],[q.left-2,q.bottom+2],[(q.left+q.right)/2,q.top-2],[(q.left+q.right)/2,q.bottom+2]].map(([x,y])=>{const pt=new DOMPoint(x,y).matrixTransform(m);try{return h.isPointInFill(pt);}catch{return false;}});return ins.some(Boolean)&&!ins.every(Boolean);});
    const onPlate=(q:typeof b)=>plates.some(ob=>q.left<ob.right+2&&q.right>ob.left-2&&q.top<ob.bottom+2&&q.bottom>ob.top-2);
    const mine=(e:Element)=>(g&&g!==svg&&g.contains(e)&&!e.matches('.faceplate,.far-face'))||(e as HTMLElement).dataset?.advice===id; /* its own role badge, and its own advice bulb (drawn after its name, outside its group) */
    const near2=[...solidGrid.near(pad(b0,lh*3+(b0.right-b0.left)))],others2=near2.filter(q=>!mine(q.e)).map(q=>q.r),ownBadges=near2.filter(q=>mine(q.e)).map(q=>q.r); /* every chassis (its own too) and other devices' badges; its own badge sits beside its name by design */
    const onDevice=(q:typeof b)=>others2.some(ob=>q.left<ob.right-1&&q.right>ob.left+1&&q.top<ob.bottom-1&&q.bottom>ob.top+1);
    /* cost of a spot: hard obstacles first (another chassis, a site plate, an outline border), then cable runs crossed */
    const moved=(q:typeof b)=>Math.abs(q.left-b.left)>.5||Math.abs(q.top-b.top)>.5; /* a moved name must not cover its own badge either (its usual spot sits beside it) */
    const cost=(q:typeof b)=>(onDevice(q)||(moved(q)&&ownBadges.some(ob=>q.left<ob.right-1&&q.right>ob.left+1&&q.top<ob.bottom-1&&q.bottom>ob.top+1))?1000:0)+(onPlate(q)?500:0)+(onBorder(q)?200:0)+inside(q);
    const base=cost(b);let best:[number,number]=[0,0];
    if(base){let bestN=base;const span=own?Math.max(0,own.width-(b.right-b.left)):0;
     const over=labelSlideLeftMax(own,b); /* accounts for the +20 px role-badge shift so a label near a hull border can slide left above its chassis */
     const dxs=[0];for(let k=24*sc;k<=span+1;k+=24*sc)dxs.push(k);for(let k=12*sc;k<=over+12*sc;k+=12*sc)dxs.push(-k);
     /* the other side of its own chassis (same small gap) is a candidate too */
     const flip=own?(b.bottom<=own.top+2?own.bottom+(own.top-b.bottom)-b.top:b.top>=own.bottom-2?own.top-(b.top-own.bottom)-b.bottom:0):0;
     for(const dy of [0,-lh,lh,...(flip?[flip]:[]),-2*lh,2*lh])for(const dx of dxs){if(!dx&&!dy)continue;const q={left:b.left+dx,right:b.right+dx,top:b.top+dy,bottom:b.bottom+dy};if(!attached(q)||nameClash(q,t))continue;const n=cost(q);if(n<bestN){bestN=n;best=[dx,dy];if(!n)break;}}}
    const nx=best[0]/sc,ny=best[1]/sc;if(Math.abs(nx-(labelDxRef.current.get(id)??0))>.01||Math.abs(ny-(labelDyRef.current.get(id)??0))>.01)moves.push([id,nx,ny]);
    const nb={...b0,left:b.left+best[0],right:b.right+best[0],top:b.top+best[1],bottom:b.bottom+best[1]} as DOMRect;boxes.set(t,nb);if(best[0]||best[1])boxGrid.add(nb,t);}
   for(const [id,nx,ny] of moves){if(nx)labelDxRef.current.set(id,nx);else labelDxRef.current.delete(id);if(ny)labelDyRef.current.set(id,ny);else labelDyRef.current.delete(id);}
   if(moves.length)setLabelFix(v=>v+1);};
  // routes settle a frame after the devices render
  const r1=requestAnimationFrame(()=>{const r2=requestAnimationFrame(run);labelRaf.current=r2;});labelRaf.current=r1;
  /* and once more after the map has settled (a glide or the hand-off's fit can land after the first pass) */const t2=handoff?window.setTimeout(()=>{if(kScale<=1.5)run();},650):0; /* right after the World hand-off the map lands on a new zoom: measure again once it has settled */
  return ()=>{live=false;cancelAnimationFrame(labelRaf.current);window.clearTimeout(t2);window.clearTimeout(resume);if(!finished&&labelFixKey.current===key)labelFixKey.current='';/* cut short: the next render measures again */};
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[labelPlace,board.cables,board.devices,kq,cam2d.zoom,view,show2D,worldMode]);
 // v32: the compatible-port set is computed once per pickup (source endpoint + held cable/optic type) and reused for
 // every frame and every rebuild of the carry — compatibility checks never run per pointer move
 const matchSrc=pendingCable?`h:${pendingCable.type}:${pendingCable.from?.device??''}:${pendingCable.from?.port??''}`:heldOptic?`o:${JSON.stringify(heldOptic)}`:wireDrag?.from?`w:${wireDrag.from.device}:${wireDrag.from.port}`:connecting&&wireStart.port?`c:${wireStart.device}:${wireStart.port}`:'';
 const matchCache=useMemo(()=>new Map<string,boolean>(),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [matchSrc,logicV]);
 // global inputs (change rarely, or only during a cable/optic operation) + per-device inputs (selection, focus, drag…):
 // selecting or dragging one device rebuilds only that device's element, not all of them
 const devGK=JSON.stringify([farLod,view,dcSide,lod,view==='network'?0:kq,roleTint,logicV,connecting,toolMode,wireStart,wireEnd,wireDrag?.from??null,pendingCable?{t:pendingCable.type,f:pendingCable.from??null}:null,heldOptic??null,modPick?.end??null,tool,practiceNext??null,recFar??null,dcGrouped.size,show2D]);
 const devKey=(x:Device)=>{const root=stackRoot(board,x).id,fp=focus&&(focus.kind==='device'?focus.id===x.id:focus.kind==='port'&&focus.device===x.id);
  return `${devGK}|${psTok(portStates[x.id])}|${labelPlace.get(x.id)??''}${labelDxRef.current.get(x.id)??''}:${labelDyRef.current.get(x.id)??''}|${pick===x.id?1:0}${fp?JSON.stringify(focus)+portSel.join(','):''}|${dragId===x.id||dcDrag?.id===x.id?1:0}|${multi.includes(root)?1:0}|${routeHover===x.id?1:0}|${tool==='configure'&&pick===x.id?configPort:''}`;};
 if(typeof window!=='undefined'&&(window as unknown as {__dbgGK?:boolean}).__dbgGK){const w=window as unknown as {__gkPrev?:unknown[];__gkDiff?:string[]};const cur=JSON.parse(devGK) as unknown[];if(w.__gkPrev)cur.forEach((v,i)=>{if(JSON.stringify(v)!==JSON.stringify(w.__gkPrev![i]))(w.__gkDiff??=[]).push(String(i));});w.__gkPrev=cur;}
 const devEl=(x:Device,make:()=>ReactNode)=>{const k=devKey(x),c=devCache.current.get(x.id);if(c&&c.dev===x&&c.gk===k)return c.el;const el=make();devCache.current.set(x.id,{dev:x,gk:k,el});return el;};
 useLayoutEffect(()=>{if(!tools&&refocusToggle.current){refocusToggle.current=false;document.querySelector<HTMLButtonElement>('[aria-controls="builder-workflow"]')?.focus();}},[tools]);
 // v32 perf: state classes replacing ancestor :has() selectors (see builder-workflow.css)
 useLayoutEffect(()=>{const sc=canvasRef.current,ls=sc?.closest('.lab-stage');if(!sc)return;
  const t=(el:Element|null|undefined,c:string,on:boolean)=>{if(el&&el.classList.contains(c)!==on)el.classList.toggle(c,on);};
  const q=(x:string)=>Boolean(sc.querySelector(x));
  t(sc,'has-tray',q('.device-tray'));t(sc,'has-tray-collapsed',q('.device-tray.collapsed'));t(sc,'has-sim',q('.sim-panel')&&!q('.bottom-dock .sim-panel'));t(sc,'has-rail',q('.tool-rail'));
  t(sc,'has-lab-guide',q('.lab-guide'));t(sc,'has-traffic',q('.traffic-panel'));t(sc,'has-subbar',q('.scene-subbar'));t(sc,'has-guide-host',Boolean(ls?.querySelector('.guide-host')));
  t(ls,'has-guide-host',Boolean(ls?.querySelector('.guide-host'))); /* .lab-stage has-viewcube / has-subbar: ui/stageFlags.ts owns them */
  for(const f of sc.querySelectorAll('.stage-fill'))t(f,'has-subbar',Boolean(f.querySelector(':scope > .scene-subbar')));
  for(const m of (ls??sc).querySelectorAll('.map-stage'))t(m,'has-swap',Boolean(m.querySelector(':scope > .dnd-swap')));
 });
 const cliDev=at(board,cliDevId??''),cliTab=(id:string)=>{const d=at(board,id);if(!d)return;setSelCables([]);select(id);setFocus(f=>f?{kind:'device',id}:f);showCli(id);};
 const cliBar=<CliTabs board={board} tabs={cliTabs} active={cliDev?.id} onShow={cliTab} onClose={id=>{const r=closeTab(cliTabs,id,cliDev?.id);setCliSt({gen:boardGen,tabs:r.tabs,dev:r.next});if(r.next&&r.next!==cliDev?.id)select(r.next);}}/>;
 const usedCli=(id:string)=>{if(cliTabs.some(t=>t.id===id&&!t.keep))putCli(id,true);};
 const cliPane=!cliDev?<div className="cd-empty"><div className="cd-bar">{cliBar}</div><p>Click a switch, router, firewall or computer on the map to open its command line here.</p></div>
  :cliKindOf(cliDev)==='host'?<HostCli key={`${boardGen}:${cliDev.id}`} device={cliDev} bar={cliBar} dock={{focusKey:cliFocus,onUsed:()=>usedCli(cliDev.id)}} run={line=>hostCommand(board,rt,cliDev.id,line)} onBoard={(b,m)=>update(b,m)} onEvents={hostEvents(cliDev)} onDesktop={()=>openConfig(cliDev.id,'desktop')} onSide={()=>moveCli('side')}/>
  :<LiveManageDrawer key={boardGen} dock={{bar:cliBar,focusKey:cliFocus,onSide:()=>moveCli('side'),onUsed:()=>usedCli(cliDev.id)}} board={board} device={cliDev} onSelectDevice={cliTab} onUpdateBoard={update}
    onTraceResult={(links,nextHops,msg)=>{setHighlight(links);setHops(nextHops);setTraceMessage(msg);note(msg);}} onOpenChassis={()=>showChassis(cliDev.id)} onDeleteDevice={removeById} onClose={stowDock} queued={cliQueue} onQueueConsumed={id=>setCliQueue(q=>q?.id===id?null:q)} pastePreset={pastePreset} onPastePresetConsumed={n=>setPastePreset(p=>p?.nonce===n?null:p)} rt={rt} onEvents={cliEvents(cliDev)}/>;
 /* the slim bar: which device the CLI is on, one click from typing */
 const slimCli=!cliBottom?undefined:cliDev?<button type="button" className="bd-slim" title={`Open the CLI of ${cliDev.name}`} onClick={()=>cliTab(cliDev.id)}><span aria-hidden="true">&gt;_</span>{cliDev.name}</button>:<span className="bd-hint">Click a device to open its CLI</span>;
 return <main ref={mainRef} className={`builder full-lab${calm?' calm':''}${board.devices.length?'':' board-empty'}${typedHow||buildHow||buildGuide||missionRef?' in-guide':''}`} data-tool={spacePan?'pan':toolMode} data-tier={ob.tier} data-first-run={ob.firstRun&&!ob.firstRun.done?'on':undefined}>
  {!worldMode&&<WorldCrumb fadeOnly onBack={()=>onNavigate?.('world')}/>} {/* v44: the builder breadcrumb carries World › site; WorldCrumb keeps only its cross-fade */}
  <div className={`lab-stage workflow-stage${dockShown&&dockMode==='docked'&&!chassisOpen?' dock-up':''}${wideDock?' wide-dock':''}${mountTools?'':' tools-closed'}${chassisOpen?' is-chassis':''}${desk&&!chassisOpen?` ws-on ws-tray-${floorMode?'none':ws.tray.mode==='float'?'float':ws.tray.edge} ws-rail-${ws.rail.mode==='float'?'float':ws.rail.edge} ws-insp-${ws.inspector.maximized?'max':ws.inspector.mode==='float'?'float':ws.inspector.edge}${ws.inspector.collapsed?' ws-insp-collapsed':''}${trayOpen?'':' ws-tray-collapsed'}`:''}`} style={desk?{['--ws-tray' as string]:`${ws.tray.size}px`,['--ws-insp' as string]:`${ws.inspector.size}px`}:undefined}>
   {desk&&<div className="ws-layer" ref={wsLayer}><SnapOverlay/></div>}
   <input ref={fileRef} type="file" accept=".atlas.json,.json,application/json" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void openFile(f);}}/>
   <header className={`lab-hud-top workflow-hud v31-hud${board.liveOps?' has-liveops':''}`}>
    <MenuBar menus={menus.filter(m=>menuShown(ob.tier,m.label))}/>
    {!mountTools&&!chassisOpen&&!worldMode&&!floorMode&&!(view==='dc'&&dcFloor)&&<nav className="dock-stepper hud-stepper" aria-label="Workflow steps">{workflow.map(([k,l],i)=><button key={k} type="button" aria-current={tool===k?'step':undefined} title={`${l} — open Build tools at step ${i+1}`} onClick={()=>setStep(k as Step)}><b>{String(i+1).padStart(2,'0')}</b><span>{l}</span></button>)}</nav>}
    {statusBar}
    {/* breadcrumb + selection live in the free right end of the workspace bar (one line, never squeezed by the menus) */}
    {(crumbs.length>1||selChip)&&<div className={`hud-context${ctxBox?` in-slot${ctxBox.w?'':' is-cramped'}`:''}`} style={ctxBox?.w?{left:ctxBox.l,width:ctxBox.w}:undefined}>{crumbs.length>1&&<nav className="breadcrumb" aria-label="You are here"><ol>{crumbs.map((c,i)=><li key={i} className={c.cls}>{c.run&&i<crumbs.length-1?<button type="button" onClick={c.run} title={c.cls==='crumb-world'?'Glide back out to the 3D city':`Back to ${c.label}`}>{c.label}</button>:<span aria-current={i===crumbs.length-1?'location':undefined}>{c.label}</span>}</li>)}</ol></nav>}{selChip}</div>}
    <div className="hud-title">
     <h1>{worldMode?(plansMode?'Plans':'World'):view==='network'?'Network Builder':'Data Center'}</h1>
     <span className="workspace-counter">{board.devices.length} {board.devices.length===1?'device':'devices'} · {board.cables.length} {board.cables.length===1?'link':'links'}</span>
    </div>
    {(unsavedDevs.length>0||layoutDirty)&&<div className="unsaved-chip-wrap"><button type="button" className="unsaved-chip" aria-expanded={unsavedOpen} onClick={()=>setUnsavedOpen(o=>!o)} title="Running configs not saved to startup, and layout changes not exported">●{unsavedDevs.length?` ${unsavedDevs.length} unsaved`:''}{unsavedDevs.length&&layoutDirty?' ·':''}{layoutDirty?(stockLab.current?' modified':' not exported'):''}</button>
     {unsavedOpen&&<div className="unsaved-pop" role="dialog" aria-label="Unsaved work"><strong>Unsaved work</strong>
      {unsavedDevs.length>0&&<><p className="fine">Running configuration differs from startup (lost on reload):</p><ul>{unsavedDevs.map(d=><li key={d.id}><button type="button" onClick={()=>{setUnsavedOpen(false);select(d.id);setFocus({kind:'device',id:d.id});zoomToDevice(d.id);}}>{d.name}</button><small>{d.n} change{d.n===1?'':'s'}</small><button type="button" onClick={()=>setDiffFor(d.id)}>Diff</button></li>)}</ul>
       <button type="button" className="primary" onClick={writeMemAll}>write mem on all ({unsavedDevs.length})</button></>}
      {layoutDirty&&<p className="fine">The layout changed since you last downloaded it. <button type="button" onClick={()=>{exportBoard();setUnsavedOpen(false);}}>Download layout</button></p>}
     </div>}</div>}
    {activitySummary&&<button type="button" className="activity-badge" title={`Activity: ${board.activity?.title}`} onClick={()=>{setActivityAuthor(false);setActivityView(true);openDock('check');}}>✓ {activitySummary}</button>}
    <div className="bell-wrap"><button type="button" className="bell" aria-label={`Notifications${bellUnread?` (${bellUnread} new)`:''}`} title={bellUnread?`${bellUnread} new — latest: ${notes50[0]?.text??''}`:'Notifications (status messages from this session)'} aria-expanded={bellOpen} onClick={()=>{setBellOpen(o=>!o);setBellUnread(0);}}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>{bellUnread>0&&<span className="bell-n">{bellUnread}</span>}</button>
     {bellOpen&&<div className="bell-pop" role="dialog" aria-label="Notifications"><header><strong>Notifications</strong><small>last {notes50.length}</small><span className="lg-spacer"/><button type="button" onClick={()=>setNotes50([])} disabled={!notes50.length}>Clear</button><button type="button" aria-label="Close notifications" onClick={()=>setBellOpen(false)}>×</button></header>
      <ol>{notes50.map((n,i)=><li key={i}><time>{new Date(n.t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</time><span>{n.text}</span></li>)}</ol>{!notes50.length&&<p className="fine">Nothing yet.</p>}</div>}</div>
    <div className="workflow-view" role="group" aria-label="Workspace display controls">
     {chassisOpen?<button onClick={()=>withViewTransition(()=>setChassisOpen(false),{kind:'chassis',dir:'back'})}>Back to workspace</button>:<>
      {!worldMode&&<label><span>View</span><select aria-label="Workspace view" value={view==='network'?(net3d?'3d':diagramOn?'diagram':'2d'):dcFloor?'floor':(three?'3d':'2d')} onChange={e=>{const v=e.target.value;withViewTransition(()=>{if(view==='network'){setNet3d(v==='3d');setDiagramOn(v==='diagram');}else{setDcFloor(v==='floor');setThree(v==='3d');if(v==='floor')openDcFloor();}},{kind:'view'});dismissHoverNow();}}><option value="2d">{view==='network'?'2D map':'Rack elevation'}</option>{view==='network'&&<option value="diagram">Diagram</option>}<option value="3d">{view==='network'?'3D bench':'3D racks'}</option>{view==='dc'&&<option value="floor">Data hall floor plan</option>}</select></label>}

      <button type="button" className="check-btn" title="Check my setup (C): what fails, why, and how to fix it" aria-pressed={checkOpen} onClick={openCheck}><span aria-hidden="true">✓</span> Check my setup</button>
      <button aria-controls="builder-workflow" aria-expanded={mountTools} title={mountTools?'Tuck Build workflow away (or click blank canvas space)':'Open optional form, rack, stacking & cable-inspection tools'} onClick={()=>{setTools(!tools);dismissHoverNow();}}>{mountTools?'Hide tools':'Show tools'}</button>
     </>}
    </div>
    {board.liveOps&&!missionRef&&!howto&&!howtoOpen&&!bootcampOpen&&!learnHost&&!buildGuide&&!chassisOpen&&<div className="lo-ops-bar" role="region" aria-label="Live Ops status">
     <div className="lo-ops-left">
      <span className="lo-ops-pill">Live Ops</span>
      <strong>{board.liveOps.siteName}</strong>
      <span className="lo-ops-meta">{board.devices.length} devices · {board.cables.length} links · Digital Twin</span>
     </div>
     <div className="lo-ops-acts">
      <button type="button" className="lo-ops-btn" onClick={()=>setLiveImportTab('cli')}>Re-import</button>
      <button type="button" className="lo-ops-btn" onClick={()=>setLiveImportTab('collector')}>Collector</button>
      <button type="button" className="lo-ops-btn" onClick={()=>{const {liveOps:_,...rest}=board;update(rest,'Exited Live Ops mode (your mapped topology is kept).');}}>Exit Live Ops</button>
     </div>
    </div>}
   </header>

   <section className="scene full-canvas" ref={canvasRef} aria-label="Build canvas" onPointerDownCapture={()=>{if(port3d)setPort3d(null);}} onContextMenu={e=>{if((e.target as Element).tagName==="CANVAS")e.preventDefault(); /* v50: the 3D views emit atlas:3d-context (right-drag pans, no menu) */}}>
    {tucked&&!worldMode&&!chassisOpen&&<button type="button" className="tucked-pill" aria-label={`Resume ${tucked.label}`} title={`Reopen ${tucked.label} (tucked when you clicked the canvas)`} onClick={resumeTucked}>↶ {tucked.label}</button>}
    {!worldMode&&wr&&!chassisOpen&&<nav className="world-arrival-mobile" aria-label="You are here"><span className="crumb-world"><button type="button" onClick={worldCrumbs[0]?.run}>← World</button></span><span title={wr.siteName}>{wr.siteName}{wr.zone?` · ${wr.zone}`:''}{crumbSel?` · ${crumbSel.name}`:''}</span></nav>}
    {hover&&quickTools&&!connecting&&!chassisOpen&&<HoverTools
     board={board}
     anchor={hover}
     stageWidth={stageWidth}
     toolsOpen={false}
     linkSource=""
     onKeep={clearHoverTimer}
     onLeave={scheduleHoverClose}
     onDismiss={dismissHoverNow}
     onManage={openCLI}
     onChassis={id=>showChassis(id)}
     onDisassemble={id=>showChassis(id,.72)}
     onRotate={id=>rotateDevice(id)}
     onQuickLink={id=>startWiring(id)}
     onStackAdd={id=>addOnTopOf(id)}
     onTogglePower={id=>{const dev=at(board,id);if(dev)patch(id,{power:!dev.power},`${dev.name}: ${dev.power?'power off':'power on'}.`);}}
     onDelete={id=>removeById(id)}
    />}

    {plansMode&&!chassisOpen?<div className="world-host plans-host"><PlansView key={boardGen} board={board} onChange={(nb,m)=>update(nb,m)} onOpenWorld={()=>onNavigate?.('world')} onOpenStudio={()=>onNavigate?.('studio')}/></div>
    :worldMode&&!chassisOpen?<div className="world-host"><WorldView key={boardGen} board={board} onChange={(nb,m)=>update(nb,m)} selectedDevice={sel?.id} initial3D={worldIn3D} onModeChange={setWorldIn3D}
      onOpenDevice={id=>openWorldTarget({deviceId:id})}
      onOpenSite={sid=>openWorldTarget({siteId:sid})}
      onOpenTool={(tid,cid)=>openInstrument(tid,cid)}
      onExplainCable={cid=>setExplain({kind:'cable',id:cid})}
      onInspectCable={cid=>{openLink(cid);onNavigate?.('network');}}
      health={sid=>{const ids=new Set(devicesIn(board,sid).map(d=>d.id));const bad=allAdvice.some(a=>ids.has(a.target.device)&&a.kind==='fix'&&a.priority>=85),warn=allAdvice.some(a=>ids.has(a.target.device)&&(a.kind==='fix'||a.kind==='setup')&&a.priority>=60);return bad?'bad':warn?'warn':'ok';}}
      healthDetail={(sid:string)=>{const ids=new Set(devicesIn(board,sid).map(d=>d.id));return allAdvice.filter(a=>ids.has(a.target.device)&&(a.kind==='fix'||a.kind==='setup')&&a.priority>=60).slice(0,3).map(a=>a.title).concat(siteWarnings(board,sid).slice(0,3));}}/></div>
    :view==='dc'&&dcFloor&&!chassisOpen?<div className="dc-floor-host"><span className="dc-floor-tip"><ProTip ctx={{where:'dc-floor',scale:'datacenter',topic:'cooling airflow power'}}/></span><DcFloor key={boardGen} board={board} siteId={dcFloorId} navTool={spacePan||toolMode==='pan'?'pan':'select'} {...(dcShow?{mode:dcShow.mode,view:dcShow.view,focus:dcShow.focus}:{})} insetLeft={0} onChange={(nb,m)=>update(nb,m)} {...({onMessage:(m:string)=>note(m)} as object)} onOpenRack={rid=>withViewTransition(()=>{setDcFloor(false);const r=board.racks.find(x=>x.id===rid);if(r){setPlacement(r.id);note(`Rack ${r.name}: drag gear into it, or open the 3D racks view.`);}},{kind:'view'})} onOpenDevice={id=>withViewTransition(()=>{setDcFloor(false);select(id);setFocus({kind:'device',id});},{kind:'view'})} render3D={hallId=><DcHall3D board={board} siteId={dcFloorId} hallId={hallId} onPortHover={onPortHover3d} {...({onOpenRack:(rid:string)=>withViewTransition(()=>{setDcFloor(false);setThree(false);const r=board.racks.find(x=>x.id===rid);if(r){setPlacement(r.id);note(`Rack ${r.name}: elevation open — drag gear into it, or switch to 3D racks.`);}},{kind:'view'})} as object)} heatMap onPickRack={rid=>note(`Rack ${board.racks.find(r=>r.id===rid)?.name??rid}`)}/>}/></div>
    :chassisOpen&&d?<><StoreView store={poseStore}>{sp=><ChassisViewer board={board} device={d} onComponent={sceneComponent} onPatch={(delta,msg)=>patch(d.id,delta,msg)} initialDisassemble={initialDisassemble} swapPose={sp} onPartDrag={onPartDrag3d} onPortHover={onPortHover3d}/>}</StoreView>{benchEl&&<div className="dnd-swap-3d">{benchEl}</div>}{carry3d}</>:!show2D?(view==='network'?<>{benchEl&&<div className="dnd-swap-3d">{benchEl}</div>}{carry3d}<StoreView store={poseStore}>{sp=><NetworkScene swapPose={sp} onPartDrag={onPartDrag3d} onPortHover={onPortHover3d} checkPath={checkPath3d} handTool={toolMode==='pan'||spacePan}
      board={board}
      highlight={highlight}
      selected={pick}
      onSelect={selectOnCanvas}
      onMove={shift}
      onHover={openHover}
      onDismissHover={dismissHoverNow}
      onInspect360={id=>showChassis(id)}
      onPort={(device,port)=>scenePort({device,port})}
      multiSelected={multi} onBoxSelect={onBoxSelect3d} onCableHover={onCableHover3d} onCableClick={onCableClick3d} selectedCable={pinCable?.id??null} cableTrace={traceN}
      onComponent={sceneComponent}
      selectedPort={focus?.kind==='port'?{device:focus.device,port:focus.port}:null}
      cableColorMode={cableMode} labels={labels3d} xray={xray} exerciseFocus={guideOpen&&exTask?.focus?{...exTask.focus,label:exTask.title,zoom:exZoom}:null} ghostCable={guideOpen?exTask?.ghost??null:null} heldCable={pendingCable?.from?{a:pendingCable.from,type:pendingCable.type}:null}
     />}</StoreView></>:<><StoreView store={poseStore}>{sp=><RackScene swapPose={sp} onPartDrag={onPartDrag3d} onPortHover={onPortHover3d} checkPath={checkPath3d} handTool={toolMode==='pan'||spacePan}
      board={board}
      onPlace={(id,drop)=>{const result=applyRackDrop(board,id,drop);if(result.issue)return note(result.issue);const v=at(result.board,id);update(result.board,drop.rack?`Mounted ${v?.name} at U${drop.unit}. Connected cables follow its ports.`:`${v?.name} moved off-rack. Connected cables remain attached.`);}}
      highlight={highlight}
      selected={pick}
      onSelect={selectOnCanvas}
      onHover={openHover}
      onDismissHover={dismissHoverNow}
      onInspect360={id=>showChassis(id)}
      onPort={(device,port)=>scenePort({device,port})}
      multiSelected={multi} onBoxSelect={onBoxSelect3d} onCableHover={onCableHover3d} onCableClick={onCableClick3d} selectedCable={pinCable?.id??null} cableTrace={traceN}
      onComponent={sceneComponent}
      selectedPort={focus?.kind==='port'?{device:focus.device,port:focus.port}:null}
      cableColorMode={cableMode} labels={labels3d} xray={xray} exerciseFocus={guideOpen&&exTask?.focus?{...exTask.focus,label:exTask.title,zoom:exZoom}:null} ghostCable={guideOpen?exTask?.ghost??null:null} heldCable={pendingCable?.from?{a:pendingCable.from,type:pendingCable.type}:null}
     />}</StoreView>{benchEl&&<div className="dnd-swap-3d">{benchEl}</div>}{carry3d}</>):(
     <div className={`stage-fill map-stage${simMode==='simulation'?' sim-mode':''}${diagramShown?' diagram-on':''}`} ref={mapStage}>
      {diagramShown&&<DiagramView key={boardGen} board={board} rt={rt} title={board.project?.site||board.project?.company||'Network diagram'} selected={pick||undefined} selectedCables={selCables} onCable={selectDiagramCable} tool={toolMode==='pan'||spacePan?'pan':'select'} clickOnly={diagramWiring||toolMode!=='select'&&toolMode!=='pan'} fitRef={diagramFit} cameraRef={cameraApi} positionsRef={diagramPositions} onDoubleDevice={showChassis} onContext={openDiagramContext} onBlank={()=>{setDiagramPortDevice('');if(!cancelHeldCable()){setPick('');tuckBlankCanvas();}}} multi={multi} onMulti={ids=>{setMulti(ids);setSelCables([]);if(ids.length)note(`Selected ${ids.length} device${ids.length===1?'':'s'} — drag one to move them together, Delete removes them, Esc clears.`);}} lit={highlight.length?highlight:undefined} fail={hops.filter(h=>!h.ok).map(h=>h.cable)}
       packet={simMode==='simulation'&&simEvents[simCursor]?.cable?{cable:simEvents[simCursor].cable!,from:simEvents[simCursor].device,n:simCursor}:undefined}
       onSelect={selectDiagramDevice} onPort={pickDiagramPort}
       onLayout={(next,msg)=>{const nb={...board};if(next&&Object.keys(next).length)nb.diagramLayout=next;else delete nb.diagramLayout;update(nb,msg);}} note={note}/>}
      {/* PT parity batch 2: with a data cable in hand the Diagram view uses the same port chooser as the 2D map (best free port first,
          every port says why); re-plugging a cable end, Automatic connection and console / power cords keep the Diagram's own list */}
      {diagramWiringDevice&&pendingCable&&!diagramReplug&&!isServiceCable(pendingCable.type)&&(()=>{const ch=portChoices(board,diagramWiringDevice.id,{type:pendingCable.type,from:pendingCable.from});if(!ch)return null;
       const el=document.querySelector(`svg.diagram-svg [data-dev="${CSS.escape(diagramWiringDevice.id)}"]`)?.getBoundingClientRect(),pt=el?{x:el.right,y:el.top}:{x:window.innerWidth/2,y:window.innerHeight/3};
       return <PortChooser key={diagramWiringDevice.id+(pendingCable.from?'|2':'|1')} choices={ch} cableLabel={CABLE_TYPES[pendingCable.type].label} fromLabel={pendingCable.from?endpointLabel(board,pendingCable.from):undefined} at={pt}
        onPick={port=>pickDiagramPort(diagramWiringDevice.id,port)} onClose={()=>setDiagramPortDevice('')}/>;})()}
      {diagramWiringDevice&&!(pendingCable&&!diagramReplug&&!isServiceCable(pendingCable.type))&&<section className="diagram-port-picker dg-builder-overlay" role="dialog" aria-label={`Choose a port on ${diagramWiringDevice.name}`}>
       <header><strong>{diagramWiringDevice.name} · choose a port</strong><button type="button" aria-label="Close port chooser" onClick={()=>setDiagramPortDevice('')}>×</button></header>
       <p>{pendingCable?CABLE_TYPES[pendingCable.type].label:autoCable!==undefined?'Automatic cable':'Connect two ports'}{pendingCable?.from?` · from ${endpointLabel(board,pendingCable.from)}`:''}</p>
       <div className="diagram-port-list">{diagramPortChoices.map(port=>{const e={device:diagramWiringDevice.id,port},a=diagramCableType?acceptsCable(board,e,diagramCableType):undefined,svc=servicePort(diagramWiringDevice,port),start=pendingCable?.from??autoCable??diagramReplugFrom,same=Boolean(!diagramReplug&&start&&sameEndpoint(start,e)),old=Boolean(diagramReplug&&replug&&sameEndpoint(diagramReplug[replug],e)),taken=Boolean(cableAt(board,e)||serviceCables(board).some(c=>sameEndpoint(c.a,e)||sameEndpoint(c.b,e))),fits=old||same||((a?a.ok:!taken&&!svc)&&(!start||start.device!==e.device));return <button type="button" key={port} disabled={!fits} onClick={()=>pickDiagramPort(e.device,port)} title={taken&&!same?'Already connected':a&&!a.ok?a.reason:undefined}>{svc?.label??portDisplayName(diagramWiringDevice,port)}</button>;})}</div>
       {!diagramPortChoices.length&&<p>No selectable ports on this device.</p>}
      </section>}
      {show2D&&<ModeRibbon mode={simMode} t={simEvents[simCursor]?.time} cursor={simCursor} total={simEvents.length} playing={simPlaying} start={simStart.current} onOpen={()=>openDock('sim')} onPlay={()=>setSimPlaying(p=>!p)} onStep={()=>{setSimPlaying(false);setSimCursor(c=>Math.min(simEvents.length-1,c+1));}}/>}
      {selBar(false)}
      {(board=>(<svg
       aria-hidden={diagramShown||undefined}
       className={`builder-diagram${lblCap>2.7?' phone-map':''}${panning?' is-panning':''}${pxPerUnit<2.76?' micro-off':''}${pxPerUnit<1.43?' brand-off':''}`}
       ref={diagram}
       viewBox={`${cam2d.x} ${cam2d.y} ${vw} ${vh}`}
       role="group"
       aria-label="Editable network diagram"
       onContextMenu={e=>{if(pendingCable||autoCable!==undefined){e.preventDefault();cancelHeldCable();return;}const tg=e.target as Element;if(tg===diagram.current||tg.getAttribute('data-bg')==='1'){const p=point(e as unknown as ReactPointerEvent<SVGElement>);onCtx(e,{kind:'canvas',pt:{x:p.x,y:p.y}});}}}
       onPointerDown={e=>{
        if(e.button!==0)return;
        const t=e.target as Element;
        if(t===diagram.current||t.getAttribute('data-bg')==='1'){
         dismissHoverNow();
         if(pendingCable||autoCable!==undefined){cancelHeldCable();return;}
         if(toolMode==='note'){const p=point(e);const n:MapNote={id:'n'+Date.now().toString(36),x:Math.round(p.x),y:Math.round(p.y),text:'Note',view};setNotes(v=>[...v,n]);note('Note added. Double-click it to edit; Delete tool removes it.');return;}
         /* v42 Select (V): a drag on empty canvas draws a selection box (Shift adds, Alt/Ctrl subtracts); Hand (H), Space held,
            touch and the middle button pan instead */
         if(toolMode!=='pan'&&!spacePan&&e.pointerType!=='touch'&&!connecting){const p=point(e),op=e.shiftKey?'add' as const:(e.altKey||e.ctrlKey||e.metaKey)?'sub' as const:'replace' as const;marqueeRef.current={pid:e.pointerId,x0:p.x,y0:p.y,op};setMarquee({x0:p.x,y0:p.y,x1:p.x,y1:p.y,op});diagram.current?.setPointerCapture(e.pointerId);return;}
         touchPts.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
         if(touchPts.current.size===2){ // v36: two fingers on the map = pinch (zoom about the fingers' centre, pan with it)
          const [a,b2]=[...touchPts.current.values()],r=diagram.current!.getBoundingClientRect(),org=camLive.current?.org??{l:r.left,t:r.top};
          panDrag.current=null;pinch.current={d0:Math.hypot(a.x-b2.x,a.y-b2.y)||1,c0:{x:(a.x+b2.x)/2,y:(a.y+b2.y)/2},cam0:camNow(),org};diagram.current?.setPointerCapture(e.pointerId);return;}
         panDrag.current={pid:e.pointerId,sx:e.clientX,sy:e.clientY,cx:cam2d.x,cy:cam2d.y,moved:false};
         diagram.current?.setPointerCapture(e.pointerId);
        }
       }}
       onPointerMove={e=>{
        if(pendingCable){
         const p=point(e);
         const mag=magneticTarget(p,pendingCable.type,pendingCable.from);
         setCablePt(mag?{x:mag.cx,y:mag.cy}:{x:p.x,y:p.y});
        }
        const w=wireRef.current;
        if(w&&e.pointerId===w.pid){
         const dist=Math.hypot(e.clientX-w.sx,e.clientY-w.sy);
         if(dist>5)w.moved=true;
         // Pulling a plugged cable out of its port (drag past 8 px from a busy port or cable end)
         if(w.busy&&w.cable&&!w.pulled&&dist>8){
          w.pulled=true;
          const anchor=sameEndpoint(w.cable.a,w.from)?w.cable.b:w.cable.a;
          const orig=board;
          const detached:Board={...board,cables:board.cables.filter(x=>x.id!==w.cable!.id)};
          w.origBoard=orig;w.anchor=anchor;w.type=w.cable.type;
          hist.current.skip=true;setBoard(detached);setSelCables([]);
          const p=point(e);
          const mag=magneticTarget(p,w.type,anchor,detached);
          setWireDrag({from:anchor,x:mag?mag.cx:p.x,y:mag?mag.cy:p.y,type:w.type,snapped:Boolean(mag)});
          note(`Pulled ${cableTitle(w.cable)} out of ${endpointLabel(orig,w.from)} — move over a fitting port to snap in, drop on canvas to unplug, or Esc to put back.`);
          return;
         }
         if(w.pulled&&w.anchor){
          const p=point(e);
          const mag=magneticTarget(p,w.type,w.anchor,board);
          setWireDrag({from:w.anchor,x:mag?mag.cx:p.x,y:mag?mag.cy:p.y,type:w.type,snapped:Boolean(mag)});
          return;
         }
         if(w.moved&&!w.busy){
          const p=point(e);
          const mag=magneticTarget(p,undefined,w.from);
          setWireDrag({from:w.from,x:mag?mag.cx:p.x,y:mag?mag.cy:p.y,snapped:Boolean(mag)});
         }
         return;
        }
        const mq=marqueeRef.current;
        if(mq&&e.pointerId===mq.pid){const p=point(e);setMarquee({x0:mq.x0,y0:mq.y0,x1:p.x,y1:p.y,op:mq.op});return;}
        const g=drag.current;
        if(g&&e.pointerId===g.pid){
         if(!g.moved&&Math.hypot(e.clientX-g.sx,e.clientY-g.sy)<4)return;
         if(!g.moved&&g.dense&&performance.now()-(g.t0??0)<220){drag.current=null;panDrag.current={pid:g.pid,sx:g.sx,sy:g.sy,cx:cam2d.x,cy:cam2d.y,moved:false};
          if(!denseHint.current){denseHint.current=true;note('Panned the map. To move a device on a busy map, press and hold on it for a moment, then drag.');}return;}
         if(!g.moved){setFocus(null);setDragId(g.dev);}g.moved=true;
         if(view==='dc'){const p=point(e);setDcDrag({id:g.dev,x:p.x-g.dx,y:p.y-g.dy});return;}
         // v32: coalesce to one step per frame — all reads (screen CTM, snapping) first, then the DOM writes, in a rAF
         dragPt.current={cx:e.clientX,cy:e.clientY};
         if(!dragRaf.current)dragRaf.current=requestAnimationFrame(()=>{dragRaf.current=0;dragStep();});
         return;
        }
        const pc=pinch.current;
        if(pc&&touchPts.current.has(e.pointerId)){touchPts.current.set(e.pointerId,{x:e.clientX,y:e.clientY});const pts=[...touchPts.current.values()];if(pts.length<2)return;
         const [a,b2]=pts,d=Math.hypot(a.x-b2.x,a.y-b2.y)||1,c={x:(a.x+b2.x)/2,y:(a.y+b2.y)/2},bx=camBox();
         const z=zoomAt(pc.cam0,bx,d/pc.d0,pc.c0.x-pc.org.l,pc.c0.y-pc.org.t,ZMIN(),ZMAX);setLive(panBy(z,bx,-(c.x-pc.c0.x),-(c.y-pc.c0.y)));if(camLive.current)camLive.current.org=pc.org;return;}
        const pd=panDrag.current;
        if(pd&&e.pointerId===pd.pid&&diagram.current){
         if(Math.hypot(e.clientX-pd.sx,e.clientY-pd.sy)>4)pd.moved=true;
         // v36: the pan writes the same camera layer as wheel / pinch / glides, so they compose instead of overwriting each other
         if(pd.moved){const sv=diagram.current;if(!sv.classList.contains('is-panning')){sv.classList.add('is-panning');camTw.current?.cancel();camTw.current=null;if(camLive.current)camLive.current.glide=false;}
          pd.lx=e.clientX;pd.ly=e.clientY;const base=pd.cam??(pd.cam=camNow());const nc=panBy(base,camBox(),-(e.clientX-pd.sx),-(e.clientY-pd.sy));pd.dx=base.x-nc.x;pd.dy=base.y-nc.y;setLive(nc);}
        }
       }}
       onDoubleClick={e=>{/* the press captured the pointer for dragging, so the browser sends the double-click here, not to the device: find the device under it */
        if(e.target!==e.currentTarget||live.current.connecting||pendingCable||toolMode!=='select')return;const el=document.elementFromPoint(e.clientX,e.clientY),id=el?.closest('[data-port],[data-service-port]')?null:el?.closest('[data-device]')?.getAttribute('data-device');if(id&&at(board,id))live.current.showChassis(id);}}
       onPointerUp={e=>{
        touchPts.current.delete(e.pointerId);if(pinch.current){if(touchPts.current.size<2){pinch.current=null;settleLive();}return;}
        const w=wireRef.current;wireRef.current=null;
        if(w&&e.pointerId===w.pid){
         const snapped=magSnapRef.current;
         setWireDrag(null);clearMagSnap();clearPressedLinks();
         if(w.fromCableId){routeDragged.current=true;window.setTimeout(()=>{routeDragged.current=false;},0);}
         if(!w.moved){
          if(w.fromCableId){openLink(w.fromCableId,{shift:e.shiftKey,openPanel:false});return;}
          portTap(w.from);return;
         }
         if(w.pulled&&w.anchor&&w.origBoard){
          const to:Endpoint|null=snapped?snapped.endpoint:(()=>{const id=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-port]')?.getAttribute('data-port');if(!id)return null;const i=id.lastIndexOf(':');return {device:id.slice(0,i),port:id.slice(i+1)};})();
          if(!to){
           // Dropped on empty canvas: record 1 clean Undo step from origBoard -> detached board
           const h=hist.current;h.past.push({b:w.origBoard,label:'Unplugged cable',t:Date.now()});if(h.past.length>150)h.past.shift();h.future=[];h.last=board;setHistTick(x=>x+1);
           setUndoBoard(w.origBoard);undoAfter.current=board;undoKind.current='delete';
           note(`Unplugged ${w.cable?cableTitle(w.cable):'cable'} from ${endpointLabel(w.origBoard,w.from)}. Undo (Ctrl+Z) restores it.`);
           return;
          }
          if(to.device===w.anchor.device||cableAt(board,to)){
           hist.current.skip=true;setBoard(w.origBoard);note(to.device===w.anchor.device?'Choose a port on another device — cable restored.':`${endpointLabel(board,to)} is already occupied — cable restored.`);return;
          }
          const ctype=w.type??cableTypesForPair(board,w.anchor,to)[0];
          const res=ctype?(getFitMode()==='manual'?manualPlug:plugCable)(board,w.anchor,to,ctype):{board:null,reason:'No compatible cable type fits that port.',seated:[] as string[]};
          if(!res.board){hist.current.skip=true;setBoard(w.origBoard);note(`${res.reason} Cable returned to ${endpointLabel(w.origBoard,w.from)}.`);return;}
          const reconnected=w.cable?reconnectCarriedCable(board,res.board,w.cable,w.anchor):res.board;
          hist.current.last=w.origBoard;setUndoBoard(w.origBoard);undoAfter.current=reconnected;undoKind.current='replace';setBoard(reconnected);
          note(`Replugged ${endpointLabel(reconnected,w.anchor)} ↔ ${endpointLabel(reconnected,to)}. Undo (Ctrl+Z) restores the previous port.`);
          return;
         }
         if(w.busy){note(`Drag a bit further to pull the cable out of ${endpointLabel(board,w.from)}, or click the port to inspect it.`);return;}
         const to:Endpoint|null=snapped?snapped.endpoint:(()=>{const id=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-port]')?.getAttribute('data-port');if(!id)return null;const i=id.lastIndexOf(':');return {device:id.slice(0,i),port:id.slice(i+1)};})();
         if(!to){note('Drop the cable end on a fitting port to connect it.');return;}
         if(to.device===w.from.device){note('Choose a port on a different device.');return;}
         if(cableAt(board,to)){note(`${endpointLabel(board,to)} already has a cable.`);return;}
         const pref=connect(w.from,to);if(pref)setFocus({kind:'port',...pref});
         return;
        }
        const mq=marqueeRef.current;marqueeRef.current=null;
        if(mq&&e.pointerId===mq.pid){setMarquee(null);const p=point(e);
         if(Math.hypot(p.x-mq.x0,p.y-mq.y0)<4/Math.max(.1,pxPerUnit/2.76)){if(mq.op==='replace')tuckBlankCanvas();return;} /* a click on empty canvas tucks open menus without cancelling */
         const r=boxSelect(mq.x0,mq.y0,p.x,p.y);
         const merge=(cur:string[],hit:string[])=>mq.op==='add'?[...new Set([...cur,...hit])]:mq.op==='sub'?cur.filter(x=>!hit.includes(x)):hit;
         const base0=multi.length?multi:pick&&mq.op!=='replace'?[pick]:[];const nm=merge(base0,r.devices),nc=merge(selCables,r.cables).filter(c=>{const cb=board.cables.find(x=>x.id===c);return cb&&(mq.op!=='replace'||true);});
         setMulti(nm);setSelCables(nc);if(nm.length===1){select(nm[0]);}
         note(nm.length||nc.length?`Selected ${nm.length} device${nm.length===1?'':'s'}${nc.length?` and ${nc.length} cable${nc.length===1?'':'s'}`:''} — drag one to move them together, Delete removes them, Esc clears.`:(r.fully?'Nothing fully inside the box (drag right-to-left to pick everything it touches).':'Nothing touches the box.'));return;}
        const g=drag.current;if(g?.moved&&e.pointerId===g.pid&&view!=='dc'){dragPt.current={cx:e.clientX,cy:e.clientY};if(dragRaf.current){cancelAnimationFrame(dragRaf.current);dragRaf.current=0;}dragStep();}
        drag.current=null;setGuides([]);guideKey.current='[]';drawGuides([]);setDragId('');commitDrag();
        if(g&&e.pointerId===g.pid&&g.moved&&view==='dc'){const p=point(e);setDcDrag(null);dropInRack(g.dev,p.x-g.dx,p.y-g.dy);}
        if(g&&e.pointerId===g.pid&&!g.moved&&!connecting){setFocus({kind:'device',id:g.dev});}
        const pd=panDrag.current;panDrag.current=null;commitPan(pd);
        if(pd&&e.pointerId===pd.pid&&!pd.moved)tuckBlankCanvas();
       }}
       onLostPointerCapture={()=>{if(pinch.current){pinch.current=null;settleLive();}touchPts.current.clear();commitPan(panDrag.current);if(dragPosRef.current)commitDrag();setDcDrag(null);setGuides([]);setDragId('');setMarquee(null);marqueeRef.current=null;drag.current=null;panDrag.current=null;abortWire();}}
       onPointerCancel={e=>{touchPts.current.delete(e.pointerId);if(pinch.current&&touchPts.current.size<2){pinch.current=null;settleLive();}if(dragPosRef.current)commitDrag();drag.current=null;panDrag.current=null;abortWire();}}
      >
       <defs><pattern id="board-grid" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.1" fill={paper('#c3ced4')}/></pattern></defs>
       <rect data-bg="1" x={cam2d.x-2000} y={cam2d.y-2000} width={vw+4000} height={vh+4000} fill="url(#board-grid)"/>
       {view==='dc'&&board.racks.map((r,i)=>{const x0=rackX0(r,i),U_H=uhOf(r),uFs={fontSize:`${Math.min(U_H*.85,Math.max(8,7.5/Math.max(kScale,.05))).toFixed(1)}px`},RACK_FACE_W=fwOf(r),RW=RACK_FACE_W+RAIL*2,h=r.units*U_H;if(cullRect&&(x0+RW+160<cullRect.x0||x0-160>cullRect.x1||RACK_TOP+h<cullRect.y0||RACK_TOP-60>cullRect.y1))return null;return <g key={r.id} className="rack-frame">
        {(()=>{/* rack header readable at fit: at least 9 px on screen, shrunk to the rack width; the long form only when it still fits */
         const long=`${rackTitle(r.id)} · ${r.units}${r.standard==='orv3'?' OU · Open Rack V3':'U · 19-inch'}${dcSide==='rear'?' · rear':''}`,short=rackTitle(r.id)+(dcSide==='rear'?' · rear':'');
         const want=Math.max(12,9/Math.max(kScale,.05)),fit=(t:string)=>Math.min(want,RW/(t.length*.58));const useLong=fit(long)*kScale>=8;const t=useLong?long:short,fs=fit(t);
         return <text x={x0+RW/2} y={RACK_TOP-22-Math.max(0,fs-12)*.6} textAnchor="middle" className="rack-name" style={{fontSize:`${fs.toFixed(1)}px`}}><title>{long}</title>{t}</text>;})()}
        {(()=>{const pw=rackPower(board,r.id,{traffic:trafficOn?.4:0}),th=rackThermal(board,r.id,{traffic:trafficOn?.4:0}),frac=pw.usableW?Math.min(1.2,pw.drawW/pw.usableW):0,warn=[...pw.warnings,...th.warnings];return <g className="rack-env" transform={`translate(${x0-8} ${RACK_TOP+h+18})`}>
         <title>{`Power ${Math.round(pw.drawW)} W of ${Math.round(pw.usableW)} W usable (${pw.feeds}${pw.feeds==='A/B'?', one feed must carry the rack':''})${pw.holdupS?` · BBU hold-up ${Math.round(pw.holdupS)} s`:''}\nHeat ${Math.round(th.heatBtu)} BTU/hr · inlet ${th.inletC.toFixed(1)} °C · exhaust ${th.exhaustC.toFixed(1)} °C${warn.length?'\n'+warn.join('\n'):''}`}</title>
         <rect width={RW+16} height="10" rx="5" className="env-track"/><rect width={(RW+16)*Math.min(1,frac)} height="10" rx="5" className={`env-fill${frac>1?' over':frac>.8?' hot':''}`}/>
         <text y="24" className="env-label">⚡ {(pw.drawW/1000).toFixed(1)} / {(pw.usableW/1000).toFixed(1)} kW · 🌡 {th.inletC.toFixed(0)}→{th.exhaustC.toFixed(0)} °C{warn.length?` · ⚠ ${warn.length}`:''}</text></g>;})()}
        <rect x={x0-8} y={RACK_TOP-12} width={RW+16} height={h+24} rx="4" className={`rack-cabinet${r.standard==='orv3'?' orv3':''}`}/>
        <rect x={x0+RAIL} y={RACK_TOP} width={RACK_FACE_W} height={h} className="rack-bay"/>
        {Array.from({length:r.units},(_,k)=><g key={k}><line x1={x0+RAIL} x2={x0+RAIL+RACK_FACE_W} y1={RACK_TOP+k*U_H} y2={RACK_TOP+k*U_H} className="rack-u-line"/><text x={x0+RAIL-6} y={RACK_TOP+k*U_H+U_H/2+3} textAnchor="end" className="rack-u" style={uFs}>{r.units-k}</text><text x={x0+RAIL+RACK_FACE_W+RAIL-2} y={RACK_TOP+k*U_H+U_H/2+3} textAnchor="start" className="rack-u rack-u-right" style={uFs}>{r.units-k}</text>{r.standard!=='orv3'&&U_H>=9&&[.25,.5,.75].map(f=>[x0+RAIL/2-1,x0+RAIL+RACK_FACE_W+RAIL/2-1].map(cx=><rect key={`${f}-${cx}`} className="rack-cagenut" x={cx-1.4} y={RACK_TOP+k*U_H+U_H*f-1.4} width="2.8" height="2.8" rx=".4"/>))}</g>)}
        <rect x={x0+2} y={RACK_TOP} width={RAIL-6} height={h} className="rack-rail"/><rect x={x0+RAIL+RACK_FACE_W+4} y={RACK_TOP} width={RAIL-6} height={h} className="rack-rail"/>
       </g>;})}
       {view==='dc'&&(()=>{const probe=dcDrag?{dev:at(board,dcDrag.id),x:dcDrag.x,y:dcDrag.y}:ghost&&ghost.sx!==undefined&&ghost.sy!==undefined?{dev:libDevice(ghost.item),x:ghost.sx,y:ghost.sy}:null;if(!probe?.dev)return null;const dev=probe.dev,t=rackTarget(dev,probe.x,probe.y,board);if(!t)return <text x={stagingX+RACK_W/2} y={RACK_TOP-4} textAnchor="middle" className="slot-label">Release to place on the staging bench</text>;const r=board.racks[t.i];
        if(t.side){const [kx,k]=zeroUScale2(r,dev),w=panelSpec(dev).w*kx,h=(panelSpec(dev).h||600)*k,cx=zeroUX(r,t.i,t.side,dev),cy=RACK_TOP+r.units*uhOf(r)/2,fw=t.why?'':zeroUFeedWarning(board,dev.id,t.side);return <g className={t.why?'slot-preview blocked':fw?'slot-preview caution':'slot-preview'} data-slot-preview={t.why?'blocked':fw?'caution':'ok'}><rect x={cx-w/2} y={cy-h/2} width={w} height={h}/><text x={cx} y={RACK_TOP-6} textAnchor="middle" className="slot-label zerou-label" style={{fontSize:`${Math.max(12,Math.min(90,14/Math.max(.1,kScale))).toFixed(1)}px`}}>{t.why||`0U · ${t.side==='left'?'left channel · feed A':'right channel · feed B'} (as seen from the rear)`}</text>{fw&&<text x={cx} y={RACK_TOP+r.units*uhOf(r)+16} textAnchor="middle" className="slot-label slot-warn" style={{fontSize:`${Math.max(12,Math.min(90,14/Math.max(.1,kScale))).toFixed(1)}px`}}>{`⚠ ${fw}`}</text>}</g>;}
        const u=t.shelf?shelfUnitsFor(dev):Math.max(1,deviceUnits(dev)),U_H=uhOf(r),y0=RACK_TOP+(r.units-(t.unit+u-1))*U_H;
        // Fit passes: say what the rack would look like with this device in it (PDU headroom, airflow) before the user lets go.
        const sp=specFor(dev),depth=sp?.dimensionsMm?.d,kg=sp?.weightKg,deep=depthFit(dev,r).warn;
        const tb=t.why?null:{...board,devices:[...board.devices.filter(v=>v.id!==dev.id),{...dev,rack:r.id,unit:t.unit}]},warn=deep||(tb?(rackPower(tb,r.id).warnings[0]??rackThermal(tb,r.id).warnings[0]??''):''),mn=tb?mountNote(tb,{...dev,rack:r.id}):'',phys=[depth?`${depth} mm deep`:'',kg?`${kg} kg${kg>TEAM_LIFT_KG?' · two-person lift':''}`:''].filter(Boolean).join(' · ');
        return <g className={t.why?'slot-preview blocked':warn?'slot-preview caution':'slot-preview'} data-slot-preview={t.why?'blocked':warn?'caution':'ok'}><rect x={rackX0(r,t.i)+RAIL} y={y0} width={fwOf(r)} height={u*U_H}/><text x={rackX(t.i)+RACK_W+12} y={y0+u*U_H/2+4} className="slot-label">{t.why?t.why:`U${t.unit}${u>1?`–U${t.unit+u-1}`:''} · ${t.shelf?`on ${at(board,t.shelf)?.name??'the shelf'} · `:''}${u}U fits ${r.name}${phys?` · ${phys}`:''}${mn?' · adapter brackets':''}`}</text>{warn&&<text x={rackX(t.i)+RACK_W+12} y={y0+u*U_H/2+20} className="slot-label slot-warn">{`⚠ ${warn}`}</text>}</g>;})()}
       {view==='dc'&&board.devices.some(d=>!d.rack)&&<g className="staging-bench"><text x={stagingX+RACK_W/2} y={RACK_TOP-22} textAnchor="middle" className="rack-name">Staging bench · not racked</text><rect x={stagingX-8} y={RACK_TOP-12} width={RACK_W+16} height={stagingBottom-RACK_TOP+12} rx="8" className="staging-area"/></g>}


       {board.devices.filter(x=>Boolean(x.stackOn)).map(x=>{
        const under=at(board,x.stackOn!);if(!under)return null;
        const [ux,uy]=nodeCoords(under),[cx,cy]=nodeCoords(x);
        const sid=`stack:${[x.id,under.id].sort().join(':')}`;
        return <path key={sid} d={`M${ux-56} ${uy} C ${ux-74} ${uy}, ${cx-74} ${cy}, ${cx-56} ${cy}`} fill="none" className={highlight.includes(sid)?'verified-cable':x.stackBackplane?'stack-ring':'copper-cable'}/>;
       })}
       {view==='network'&&show2D&&siteFramesEl/* v44: each building's devices in a labelled site frame · v48: memoized on positions/sites, not re-drawn per edit */}
       {view==='network'&&svcCords()/* network map: power/console cords under the data cables */}
       {view==='network'&&cableLayer}
       {guideOpen&&exTask?.ghost&&show2D&&(()=>{const g=exTask.ghost,da=at(board,g.a.device),db=at(board,g.b.device);if(!da||!db||!ports(da).includes(g.a.port)||!ports(db).includes(g.b.port))return null;const [ax,ay]=portCoords(da,g.a.port),[bx,by]=portCoords(db,g.b.port),sg=60;const d=`M${ax} ${ay} C ${ax} ${ay+sg}, ${bx} ${by+sg}, ${bx} ${by}`;const col=cableColor(board,{id:'ghost',a:g.a,b:g.b,media:/cat6/.test(g.type)?'copper':'fiber',type:g.type} as Cable,'type').color;
        return <g className="ghost-cable" pointerEvents="none"><path d={d} style={{stroke:col}}/><circle cx={ax} cy={ay} r="9"/><circle cx={bx} cy={by} r="9"/><text x={(ax+bx)/2} y={Math.max(ay,by)+sg*.8}>{CABLE_TYPES[g.type]?.label??g.type}</text></g>;})()}
       {guideOpen&&exTask?.focus&&show2D&&(()=>{const dv=at(board,exTask.focus.device);if(!dv)return null;const [fx,fy]=exTask.focus.port&&ports(dv).includes(exTask.focus.port)?portCoords(dv,exTask.focus.port):nodeCoords(dv);return <g className="ex-focus" pointerEvents="none"><circle cx={fx} cy={fy} r={exTask.focus.port?12:Math.max(panelSpec(dv).w,panelSpec(dv).h)/2+14}/><path d={`M${fx} ${fy-(exTask.focus.port?16:panelSpec(dv).h/2+18)} l-7 -12 h14 z`}/></g>;})()}
       {notes.filter(n=>n.view===view).map(n=><g key={n.id} className="map-note" transform={`translate(${n.x} ${n.y})`} onPointerDown={e=>{e.stopPropagation();if(toolMode==='delete'){setNotes(v=>v.filter(x=>x.id!==n.id));}}} onDoubleClick={()=>{const t=window.prompt('Edit note',n.text);if(t!==null)setNotes(v=>v.map(x=>x.id===n.id?{...x,text:t.slice(0,240)||'Note'}:x));}}>
        <rect x="0" y="0" width={Math.min(220,Math.max(60,n.text.length*6.4+16))} height="26" rx="4"/><text x="8" y="17">{n.text.length>34?n.text.slice(0,33)+'…':n.text}</text></g>)}
       {view==='dc'&&dcSide==='front'&&<g className="dc-cables">{cableLayer}</g>}
       {cullRect&&board.devices.filter(d=>!inCull(d)).map(d=><g key={'culled-'+d.id} data-device={d.id} className="culled" aria-hidden="true"/>)}
       {[...(cullRect?board.devices.filter(inCull):board.devices)].sort((u,v)=>{const lift=(d:Device)=>view==='dc'&&dcDrag?.id===d.id?4:0; /* v32: stable z-order on the map — lifting the dragged/selected device re-ordered the keyed list, and React then re-inserted every device after it (~7k nodes, a 30 ms style recalc on drop); the drag layer already draws the lifted copy on top */return tierOf(u).index-tierOf(v).index||lift(u)-lift(v);}).map(x=>devEl(x,()=>{
        const [nx,ny]=nodeCoords(x),tier=tierOf(x),base=stackRoot(board,x),inRack=view==='dc'&&board.racks.some(r=>r.id===x.rack)&&Boolean(deviceUnits(x))&&dcDrag?.id!==x.id;
        return <g key={x.id} data-device={x.id} className={`schematic-device${dragId===x.id||dcDrag?.id===x.id?' is-dragging':''}${multi.includes(stackRoot(board,x).id)?' is-multi':''}${routeHover===x.id?' route-target':''}`} transform={`translate(${nx} ${ny})${devScale2(x)[1]!==1?` scale(${devScale2(x).map(v=>v.toFixed(4)).join(' ')})`:''}`} onPointerEnter={e=>{if(drag.current?.moved||panDrag.current||wireRef.current||cordActive.current)return;const el=e.currentTarget;window.clearTimeout(hoverIntent.current);
          /* v32: hover is CSS-only (instant highlight); the status card and its cable labels follow after a short rest so sweeping the pointer across a big board re-renders nothing */
          hoverIntent.current=window.setTimeout(()=>{if(drag.current?.moved||panDrag.current)return;setHoverDev(x.id);live.current.anchorFromDom(x.id,el);},110);}} onPointerMove={clearHoverTimer} onPointerLeave={()=>{window.clearTimeout(hoverIntent.current);if(drag.current?.moved)return;setHoverDev(h=>h===x.id?'':h);scheduleHoverClose();}}>
         <g onContextMenu={e=>live.current.onCtx(e,{kind:'device',id:x.id})} role="button" tabIndex={0} aria-label={'Select '+x.name} aria-pressed={pick===x.id} onDoubleClick={()=>{const {connecting,showChassis}=live.current;if(!connecting)showChassis(x.id);}}
          onPointerDown={e=>{const {connecting,view,multi,pick,toolMode,cam2d,board,pendingCable:pc,autoCable:ac,showChassis,toolTap,selectOnCanvas,shift,removeById,point,cablePortClick:cpc,portTap:ptap}=live.current;
           if(e.button!==0)return;e.stopPropagation();dismissHoverNow();
           {const sp=(e.target as Element).closest?.('[data-service-port]');if(sp&&!connecting){live.current.cordCarry(e,sp);return;}} /* a PSU inlet / PDU outlet starts a cord, never a device drag */
           if(e.shiftKey&&!connecting&&view==='network'){const r=stackRoot(board,x).id;setMulti(m=>m.includes(r)?m.filter(v=>v!==r):[...(m.length?m:pick&&at(board,pick)?[stackRoot(board,at(board,pick)!).id]:[]),r]);return;}
           /* a port the cable has snapped onto connects at once; a click on the device body asks which port, like Packet Tracer (the list offers the best free port first) */
           if(heldOptic&&!connecting){e.preventDefault();live.current.seatHeld(heldOptic,x.id);return;}
           if(pc){const snap=magSnapRef.current;clearMagSnap();if(snap&&snap.endpoint.device===x.id){cpc({device:x.id,port:snap.endpoint.port});return;}if(pc.from&&pc.from.device===x.id){note('Choose a port on a different device — the cable starts here.');return;}e.preventDefault()/* keep the browser's mousedown focus off the device, so the list has the keyboard at once */;setPortPick({device:x.id,x:e.clientX,y:e.clientY});return;}
           if(ac!==undefined){const p=pickAutoPortForDevice(board,x.id,ac);if(p)ptap({device:x.id,port:p});else note(`${x.name} has no free compatible port for Automatic connection.`);return;}
           if(!connecting&&!spacePan&&toolTap(x.id))return;
           if((toolMode==='pan'||spacePan)&&!connecting){panDrag.current={pid:e.pointerId,sx:e.clientX,sy:e.clientY,cx:cam2d.x,cy:cam2d.y,moved:false};diagram.current?.setPointerCapture(e.pointerId);return;} /* Hand never moves or selects devices */
           selectOnCanvas(x.id);
           if(connecting)return;
           const p=point(e),ref=view==='dc'?{x:nx,y:ny}:base,ids=multi.includes(base.id)?multi:[base.id];if(!multi.includes(base.id))setMulti([]);const group=ids.map(id=>at(board,id)).filter((v):v is Device=>Boolean(v)).map(v=>({id:v.id,x:v.x,y:v.y}));/* v37 UX-5: on dense maps (many devices, or a device drawn small) a quick drag pans the map; moving a device needs a short hold first */
           const elW=(e.currentTarget as Element).getBoundingClientRect().width,dense=view==='network'&&!multi.includes(base.id)&&(board.devices.length>40||elW<72);
           drag.current={id:base.id,dev:x.id,pid:e.pointerId,dx:p.x-ref.x,dy:p.y-ref.y,sx:e.clientX,sy:e.clientY,moved:false,group,px:p.x,py:p.y,t0:performance.now(),dense};diagram.current?.setPointerCapture(e.pointerId);
          }}
          onKeyDown={e=>{const {connecting,view,multi,pick,toolMode,cam2d,board,showChassis,toolTap,selectOnCanvas,shift,removeById,point}=live.current;
           const arrow:Record<string,[number,number]>={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]};
           /* v37 UX-17: Alt+arrow moves focus to the nearest device that way (plain arrows nudge the device); Shift+F10 / Menu opens its context menu */
           if(arrow[e.key]&&e.altKey){e.preventDefault();const me=e.currentTarget.getBoundingClientRect(),[ux,uy]=arrow[e.key],cx=me.left+me.width/2,cy=me.top+me.height/2;let best:{el:HTMLElement|SVGElement;d:number}|null=null;
            for(const el of document.querySelectorAll<SVGGElement>('svg.builder-diagram [data-device] > [role=button]')){if(el===e.currentTarget)continue;const r=el.getBoundingClientRect(),dx=r.left+r.width/2-cx,dy=r.top+r.height/2-cy,along=dx*Math.sign(ux)+dy*Math.sign(uy);if(along<=4)continue;const d=along+Math.abs(ux?dy:dx)*2;if(!best||d<best.d)best={el,d};}
            best?.el.focus();}
           else if(e.key==='ContextMenu'||(e.key==='F10'&&e.shiftKey)){e.preventDefault();const r=e.currentTarget.getBoundingClientRect();live.current.onCtx({preventDefault(){},stopPropagation(){},clientX:r.left+r.width/2,clientY:r.top+r.height/2} as unknown as React.MouseEvent,{kind:'device',id:x.id});}
           else if(arrow[e.key]){e.preventDefault();const [dx,dy]=arrow[e.key];shift(base.id,base.x+dx,base.y+dy);}
           else if(e.key==='Enter'&&pick===x.id&&!connecting&&toolMode==='select'&&live.current.typeInCli(x.id))e.preventDefault(); /* Enter on the selected device goes on into its CLI */
           else if(e.key==='Enter'||e.key===' '){e.preventDefault();selectOnCanvas(x.id);}
           else if((e.key==='Delete'||e.key==='Backspace')&&e.target===e.currentTarget){e.preventDefault();removeById(x.id);} /* keyboard delete on a focused device (Undo delete restores) */
          }}>
          {/* v37 UX-4: the whole device box is its hit area (laptop / desktop art leaves gaps that used to fall through to the map) */}
          {(()=>{const ps=panelSpec(x);return <rect className="dev-hit" x={-ps.w/2-8} y={-ps.h/2-8} width={ps.w+16} height={ps.h+16} fill="transparent" aria-hidden="true"/>;})()}
          {(()=>{const rs=roleStyle(x,board),ps=panelSpec(x);return roleTint&&!inRack?<rect className="role-accent" x={-ps.w/2-4} y={-ps.h/2-4} width={ps.w+8} height={ps.h+8} rx="6" style={{stroke:rs.color}}/>:null;})()}
          {farLod?<FarFace device={x} linked={linkedSig.get(x.id)??''} side={view==='dc'&&!x.zeroU?(dcSide==='rear'?'rear':'front'):undefined}/>:<MapFace ports={portStates[x.id]} logic={logicV} board={committedBoard} device={committedBoard===board?x:at(committedBoard,x.id)??x} lod={lod} side={view==='dc'&&!x.zeroU?(dcSide==='rear'?'rear':'front'):undefined} selected={pick===x.id||focus?.kind==='device'&&focus.id===x.id}/>}
          {!(inRack&&dcGrouped.has(x.id))&&!(view==='dc'&&x.zeroU)/* 0U strips are drawn non-uniformly scaled: no stretched role badge */&&(()=>{const rs=roleStyle(x,board),ps=panelSpec(x),bx=inRack?ps.w/2+RAIL+10:-ps.w/2,by=inRack?0:-ps.h/2-12,sc=kq>1.5?1.5/kq:kq<.95?Math.min(lblCap,1/kq):1;
            /* v36: on the network map the badge's counter-scale is the CSS variable --map-s (set once per settled zoom), so a zoom never rebuilds device elements */
            return <g className="role-badge" {...(view==='network'?{style:{transform:`translate(${bx}px,${by}px) scale(var(--map-s,1)) translate(8px,0px)`}}:{transform:`translate(${bx+8*sc} ${by}) scale(${sc})`})}><title>{rs.label}</title><circle r="9" style={{fill:rs.color}}/><g transform="translate(-6.5 -6.5) scale(.54)"><path d={rs.icon} style={{stroke:rs.ink}}/></g></g>;})()}
          {!inRack&&view==='network'&&Math.abs(labelDyRef.current.get(x.id)??0)>14&&(()=>{const dy=labelDyRef.current.get(x.id)!,ps=panelSpec(x),bot=labelPlace.get(x.id)==='bottom',lx=-ps.w/2+(labelDxRef.current.get(x.id)??0)+12,ty=(bot?ps.h/2+6+11:-ps.h/2-8)+dy;
           /* v46 QA: a name moved more than a line from its chassis keeps a short leader to it */return <line className="dev-leader" x1={lx} y1={bot?ty-12:ty+3} x2={lx} y2={bot?ps.h/2:-ps.h/2} stroke="#94a3b8" strokeWidth={1} strokeDasharray="2 2" pointerEvents="none"/>;})()}
          {!(inRack&&dcGrouped.has(x.id))&&!(view==='dc'&&x.zeroU)&&<text x={inRack&&sideLabel(x,11).inside?-panelSpec(x).w/2+8:(inRack?panelSpec(x).w/2+RAIL+10+rightStripW(x.rack):-panelSpec(x).w/2)+(view==='network'?(labelDxRef.current.get(x.id)??0):(kq>1.5?20*1.5/kq:kq<.95?Math.min(54,20/kq):20))} y={(inRack?(sideLabel(x,11).inside?3:4):labelPlace.get(x.id)==='bottom'?panelSpec(x).h/2+6+(view==='network'?0:(kq>1.5?11*1.5/kq:kq<.95?Math.min(lblCap*11,11/kq):11)):-panelSpec(x).h/2-8)+(!inRack&&view==='network'?(labelDyRef.current.get(x.id)??0):0)} data-dev={x.id} data-nudge={!inRack&&view==='network'&&(labelDyRef.current.get(x.id)||labelDxRef.current.get(x.id))?'1':undefined} className={`dev-name${labelPlace.get(x.id)==='crowded'?' is-crowded':''}${inRack&&sideLabel(x,11).inside?' in-face':''}`} style={(()=>{if(view==='network'&&!inRack){const [skx,sky]=devScale2(x);if(Math.abs(skx-1)>.01||Math.abs(sky-1)>.01){/* v45 re-check: a device drawn squashed (0U PDUs are scaled 0.8 × 0.22) gets its label counter-scaled, so it reads at the normal size */return {fontSize:'calc(11px * var(--map-s, 1))',transformBox:'fill-box',transformOrigin:'0 100%',transform:`translate(calc(20px * var(--map-s, 1) / ${skx}),${labelPlace.get(x.id)==='bottom'?`calc(11px * var(--map-s, 1) / ${sky})`:'0px'}) scale(${(1/skx).toFixed(4)},${(1/sky).toFixed(4)})`};}return {fontSize:'calc(11px * var(--map-s, 1))',transform:`translate(calc(20px * var(--map-s, 1)),${labelPlace.get(x.id)==='bottom'?'calc(11px * var(--map-s, 1))':'0px'})`};}const base=kq>1.5?11*1.5/kq:kq<.95?Math.min(lblCap*11,11/kq):11;
            // In a rack elevation the label lives in the gap to the next rack: shrink it to fit instead of running under the neighbour.
            const fs=sideLabel(x,base).fs;return fs===11?undefined:{fontSize:`${fs.toFixed(2)}px`};})()}><tspan className={x.kind==='patch'?'dev-dot passive':deviceOnline(x)?'dev-dot on':'dev-dot off'}>●</tspan> {view==='network'&&!inRack&&(()=>{const [k1,k2]=devScale2(x);return Math.abs(k1-1)>.01||Math.abs(k2-1)>.01;})()?x.name.split(' · ')[0]/* v46 QA P2-15: a slim 0U PDU on the map carries its short name (the full one is in the tooltip) so neighbours' labels never collide */:sideLabel(x,11).text}{tier.total>1&&view==='network'?` · stack ${tier.index+1}/${tier.total}`:''}{(()=>{const pn=plannedNameOf(x);return pn&&pn!==x.name?<tspan className="dev-planned">{' '}→ {pn}</tspan>:null;})() /* v46: a factory-named device shows the name the mission plans for it (EDGE-A, RR-1…) */}{/* v33 (B17): the side tag (Front / Rear I/O…) moved to the tooltip; only the DC rear view and a powered-off state stay in the label */}{!(inRack&&board.racks.length>1)&&(view==='dc'&&dcSide==='rear'||x.kind!=='patch'&&!deviceOnline(x))&&<tspan className="dev-sub">{'  '}{view==='dc'&&dcSide==='rear'?'Rear':''}{x.kind!=='patch'&&!deviceOnline(x)?`${view==='dc'&&dcSide==='rear'?' · ':''}powered off`:''}</tspan>}<title>{`${x.name}${plannedNameOf(x)&&plannedNameOf(x)!==x.name?` (planned: ${plannedNameOf(x)})`:''} · ${panelSpec(x).view}`}</title></text>}
         </g>
         {!farLod&&!(view==='dc'&&dcSide==='rear'&&inRack)&&ports(x).map(p=>{
          const face=view==='dc'&&!x.zeroU?(dcSide==='rear'?'rear':'front'):undefined,e={device:x.id,port:p},j=faceJack(x,p,face),installed=cableAt(board,e);if(!j)return null;
          const hb=portHitBox(x,p,face)!,hw=hb.w,hh=hb.h,cx=j.x+j.w/2,cy=j.y+j.h/2;
          const held=pendingCable,src=held?held.from:wireDrag?.from??(connecting&&wireStart.port?wireStart:null);
          const source=Boolean(src&&sameEndpoint(src,e))||connecting&&sameEndpoint(wireStart,e),dest=connecting&&sameEndpoint(wireEnd,e);
          const copperHeld=Boolean(held&&cableMech(held.type).medium==='copper'),copperJack=portMedium(x,p)==='copper'||/^T(1|10)G$/.test(String(portOptic(x,p)));
          const mk=`${x.id}:${p}`;let match=matchCache.get(mk);
          if(match===undefined){match=heldOptic?opticFit(x,p,heldOptic).ok:held&&copperHeld&&!copperJack?false:held?(!held.from||held.from.device!==x.id)&&acceptsCable(board,e,held.type).ok:Boolean(src&&src.device!==x.id&&!installed&&cableTypesForPair(board,src,e).length>0);matchCache.set(mk,match);}
          const selected=focus?.kind==='port'&&sameEndpoint(focus,e)||(portSel.length>1&&focus?.kind==='port'&&focus.device===x.id&&portSel.includes(p))||tool==='configure'&&pick===x.id&&p===(configPort||ports(x)[0]);
          const next=(!src&&practiceNext&&(sameEndpoint(practiceNext.a,e)||sameEndpoint(practiceNext.b,e)))||Boolean(modPick&&sameEndpoint(modPick.end,e))||Boolean(recFar&&sameEndpoint(recFar,e));
          const title=`${x.name} · ${portDisplayName(x,p,'long')} — ${endpointConnectorText(x,p)} — ${installed?'linked':match?'compatible and free':'free'}`;
          return <g onContextMenu={e=>live.current.onCtx(e,{kind:'port',id:x.id,port:p})} key={p} data-port={`${x.id}:${p}`} role="button" tabIndex={pick===x.id||connecting||wireStart.device===x.id?0:-1} /* v37 UX-17: a device's ports join the Tab order once it is selected */ aria-label={title} aria-pressed={Boolean(source||dest||selected)} className={`diagram-port port-${portMedium(x,p)}${installed?' port-busy':''}${source||dest?' port-source':''}${selected?(portSel.length>1?' port-selected port-multi':' port-selected'):''}${match?' port-match':''}${next?' port-next':''}${(src||held||heldOptic)&&!source&&!dest&&!match?' port-dim':''}`} style={cableMode==='vlan'?{'--port-tint':vlanColor((x.portProfiles?.[p] as {vlan?:number}|undefined)?.vlan??x.vlan??1)} as React.CSSProperties:undefined}
           onPointerDown={ev=>{if(ev.button!==0)return;ev.stopPropagation();dismissHoverNow();setHoverPort(null);const {pendingCable:pc,autoCable:ac,cablePortClick:cpc,portTap:ptap}=live.current;if(heldOptic){ptap(e);return;}if(pc){clearMagSnap();cpc(e);return;}if(ac!==undefined){ptap(e);return;}if((toolMode==='pan'||spacePan)&&!connecting){panDrag.current={pid:ev.pointerId,sx:ev.clientX,sy:ev.clientY,cx:cam2d.x,cy:cam2d.y,moved:false};diagram.current?.setPointerCapture(ev.pointerId);return;} /* v42 Hand: a port is just more canvas */shiftRef.current=ev.shiftKey||ev.ctrlKey||ev.metaKey;wireRef.current={from:e,pid:ev.pointerId,sx:ev.clientX,sy:ev.clientY,moved:false,busy:Boolean(installed),cable:installed};diagram.current?.setPointerCapture(ev.pointerId);}}
           onFocus={()=>setHoverPort(e)} onBlur={()=>setHoverPort(h=>h&&sameEndpoint(h,e)?null:h)} /* v40: keyboard focus on a port shows its card too */
           onPointerEnter={()=>{if(drag.current?.moved||panDrag.current)return;window.clearTimeout(portIntent.current);portIntent.current=window.setTimeout(()=>setHoverPort(e),90);}} onPointerLeave={()=>{window.clearTimeout(portIntent.current);if(drag.current?.moved||panDrag.current)return;setHoverPort(h=>h&&sameEndpoint(h,e)?null:h);}}
           onKeyDown={ev=>{const {portTap}=live.current;if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();portTap(e);}}}>
           <title>{title}</title><rect className="port-hit" x={cx-hw/2} y={cy-hh/2} width={hw} height={hh} rx="3"/><rect className="port-ring" x={j.x} y={j.y} width={j.w} height={j.h} rx=".5" vectorEffect="non-scaling-stroke"/>{cableMode==='vlan'&&<rect className="port-tint" x={j.x} y={j.y} width={j.w} height={j.h} rx=".5" vectorEffect="non-scaling-stroke"/> /* v49: aperture-only highlight (clipped to the jack's own shape); VLAN overlay rings the aperture edge */}
           {(source||dest||selected||match||next)&&<text className="port-label" x={cx} y={j.y<0?j.y-3:j.y+j.h+7} textAnchor="middle">{portDisplayName(x,p,'short')}</text>}
          </g>;
         })}
        </g>;
       }))}
       {view==='dc'&&board.devices.filter(d=>d.zeroU&&dcPos.has(d.id)&&dcDrag?.id!==d.id).map(d=>{const [cx]=nodeCoords(d),r=board.racks.find(q=>q.id===d.rack);if(!r)return null;const h=Math.min(r.units*uhOf(r),ZERO_U_MM/((r.standard==='orv3'?48:44.45)/uhOf(r)));return <g key={'zl'+d.id} className="zerou-name" pointerEvents="none"><text x={cx} y={RACK_TOP+r.units*uhOf(r)/2-h/2-6} textAnchor="middle">{d.name}</text><text x={cx} y={RACK_TOP+r.units*uhOf(r)/2+h/2+12} textAnchor="middle" className="sub">{`0U · feed ${d.zeroU!.side==='left'?'A':'B'}`}</text></g>;})}
       {view==='dc'&&board.racks.length>0&&<g className="overhead-tray" aria-hidden="true"><rect x={60-20} y={TRAY_Y} width={(board.racks.length-1)*(RACK_W+RACK_GAP)+RACK_W+40} height="16" rx="2"/>{Array.from({length:Math.ceil(((board.racks.length-1)*(RACK_W+RACK_GAP)+RACK_W+40)/24)},(_,k)=><line key={k} x1={60-20+k*24} x2={60-20+k*24} y1={TRAY_Y} y2={TRAY_Y+16}/>)}<text x={60+(board.racks.length-1)*(RACK_W+RACK_GAP)+RACK_W+16} y={TRAY_Y-4} textAnchor="end">Overhead ladder tray</text></g>}
       {view==='dc'&&dcRuns.map(run=>{const i=board.racks.findIndex(r=>r.id===run.rack),r=board.racks[i];if(!r)return null;const U_H=uhOf(r),y1=RACK_TOP+(r.units-run.topUnit)*U_H,y2=RACK_TOP+(r.units-run.bottomUnit+1)*U_H,x0=rackX0(r,i)+RAIL,w=fwOf(r),h=y2-y1,l2=run.count>1?run.label.replace(/shelf$/,'shelve').replace(/([^s])$/,'$1s'):run.label,fs=Math.min(h*.3,(w-14)/(Math.max(8,l2.length)*.66)),cy=(y1+y2)/2; /* bold 800 glyphs ≈ .62 em: fit the model line inside the rack with a 7-unit margin */
        // Low-zoom group label drawn over the run inside the rack (two lines: count, model), so it never spills onto the next rack.
        return <g key={`run-${run.rack}-${run.topUnit}`} className="rack-run" pointerEvents="none"><title>{`${run.count} × ${run.label}${run.total>run.count?` (${run.total} in this rack)`:''}`}</title><rect x={x0+3} y={y1+3} width={w-6} height={h-6} rx="4" fill="rgba(15,23,42,.66)" stroke="rgba(226,232,240,.6)" strokeWidth={Math.max(1.5,1.5/kScale)}/><text x={x0+w/2} y={cy-fs*.15} textAnchor="middle" style={{fontSize:`${(fs*1.15).toFixed(1)}px`,fontWeight:800,fill:'#f8fafc'}}>{run.count} ×</text><text x={x0+w/2} y={cy+fs*.95} textAnchor="middle" style={{fontSize:`${fs.toFixed(1)}px`,fontWeight:700,fill:'#e2e8f0'}}>{l2}</text></g>;})}
       <g ref={guideLayer} className="snap-guides" pointerEvents="none"/>
       {guides.map((gd,i)=>gd.x!==undefined?<line key={i} className="snap-guide" x1={gd.x} x2={gd.x} y1={cam2d.y-50} y2={cam2d.y+vh+50}/>:<line key={i} className="snap-guide" y1={gd.y} y2={gd.y} x1={cam2d.x-50} x2={cam2d.x+vw+50}/>)}
       {show2D&&!quiet&&level!=='expert'&&!(exState&&guideOpen)&&board.devices.filter(x=>(adviceByDevice.get(x.id)??0)>0).map(x=>{const [cx,cy]=nodeCoords(x),ps=panelSpec(x),sc=kScale>1.5?1.5/kScale:kScale<.95?Math.min(lblCap,1/kScale):1,n=adviceByDevice.get(x.id)!;return <g key={'adv'+x.id} data-advice={x.id} className="advice-badge" transform={`translate(${view==='network'?Math.max(cx+ps.w/2-9*sc,cx-ps.w/2+(30+(x.name.length+2+((p=>p&&p!==x.name?p.length+3:0)(plannedNameOf(x))))*6.6)*sc) /* v47: after the planned-name tag too */:cx+ps.w/2+6*sc} ${cy-ps.h/2-12*sc}) scale(${sc})`} onPointerDown={e=>{e.stopPropagation();select(x.id);setFocus({kind:'device',id:x.id});setLiveOpen(false);}} onPointerUp={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}><title>{n} suggested step{n===1?'':'s'} — click to see them</title><circle r="8.5"/><path d="M-2.2 3.2h4.4M-1.6 5h3.2M0-5.2a3.6 3.6 0 0 1 2.2 6.4c-.5.4-.8.9-.8 1.5h-2.8c0-.6-.3-1.1-.8-1.5A3.6 3.6 0 0 1 0-5.2z"/></g>;})}
       {view==='network'&&show2D&&(()=>{
        // v32: cable labels for the hovered / selected device, placed greedily along each cord's channel run (middle,
        // then ±25 % / ±45 % of the run, then just above / below the channel) so they never cover a chassis, its jacks
        // or another label; a label moved off the run's middle gets a short leader line; with no free slot the
        // lowest-priority labels (hovered before selected, later cords first) are dropped.
        const ids=[focusDevice?.id,hoverDev].filter(Boolean) as string[];if(!ids.length)return null;
        const list=board.cables.filter(c=>ids.some(id=>c.a.device===id||c.b.device===id)).sort((p,q)=>Number(!(focusDevice&&(p.a.device===focusDevice.id||p.b.device===focusDevice.id)))-Number(!(focusDevice&&(q.a.device===focusDevice.id||q.b.device===focusDevice.id)))).slice(0,16);
        const sc=kScale<.95?Math.min(2.5,1/kScale):kScale>1.5?1.5/kScale:1,h=16*sc;
        const nfs=kScale>1.5?11*1.5/kScale:kScale<.95?Math.min(lblCap*11,11/kScale):11,nsc=kScale>1.5?1.5/kScale:kScale<.95?Math.min(lblCap,1/kScale):1;
        // obstacles: every chassis plus its name row — the real text extent (names can run past a narrow chassis), top or bottom
        const bodies=board.devices.flatMap(v=>{const [vx,vy]=nodeCoords(v),ps=panelSpec(v),bot=labelPlace.get(v.id)==='bottom',nw=20*nsc+(v.name.length+2)*nfs*.6,x0=vx-ps.w/2;
         return [{x0:x0-3,x1:vx+ps.w/2+3,y0:vy-ps.h/2-3,y1:vy+ps.h/2+3},bot?{x0:x0-3,x1:x0+nw+3,y0:vy+ps.h/2,y1:vy+ps.h/2+nfs+10}:{x0:x0-3,x1:x0+nw+3,y0:vy-ps.h/2-nfs-10,y1:vy-ps.h/2}];});
        const placed:{x0:number;x1:number;y0:number;y1:number}[]=[],mg=3*sc;const free=(b:{x0:number;x1:number;y0:number;y1:number})=>!bodies.some(o=>b.x0<o.x1+mg&&b.x1>o.x0-mg&&b.y0<o.y1+mg&&b.y1>o.y0-mg)&&!placed.some(o=>b.x0<o.x1+4*sc&&b.x1>o.x0-4*sc&&b.y0<o.y1+2*sc&&b.y1>o.y0-2*sc);
        return list.map(c=>{const da=at(board,c.a.device),db=at(board,c.b.device);if(!da||!db)return null;const [x1,y1]=portCoords(da,c.a.port),[x2,y2]=portCoords(db,c.b.port),[mx,my]=cableMid(c,x1,y1,x2,y2);
         const lbl=`${cableTitle(c)}${carrier(board,c)?'':' · down'}`,w=(lbl.length*5.8+12)*sc,span=Math.abs(x2-x1);
         const cands:[number,number][]=[[mx,my],...[.25,-.25,.45,-.45].map(f=>[mx+f*span,my] as [number,number]),[mx,my-h*1.1],[mx,my+h*1.1],...[.25,-.25].flatMap(f=>[[mx+f*span,my-h*1.1],[mx+f*span,my+h*1.1]] as [number,number][])];
         const at2=cands.find(([px,py])=>free({x0:px-w/2,x1:px+w/2,y0:py-h/2,y1:py+h/2}));if(!at2)return null;
         const [px,py]=at2;placed.push({x0:px-w/2,x1:px+w/2,y0:py-h/2,y1:py+h/2});const moved=Math.hypot(px-mx,py-my)>h*.6;
         return <g key={'cl'+c.id} data-cable-label={c.id} className="cable-label" pointerEvents="none">{moved&&<path className="cable-label-leader" d={`M${mx} ${my} L${px} ${py}`}/>}<g transform={`translate(${px} ${py}) scale(${sc})`}><title>{lbl}</title><rect x={-(lbl.length*5.8+12)/2} y="-8" width={lbl.length*5.8+12} height="16" rx="8"/><text y="3.5" textAnchor="middle">{lbl}</text></g></g>;});})()}
       {lightLayer(board)/* board here is the drawn board (live drag positions); each light sits on the cable just outside the box it plugs into */}
       {simCursor>=0&&simEvents[simCursor]&&(()=>{const ev=simEvents[simCursor],dv=at(board,ev.device);if(!dv)return null;
        const nd=ev.nextDevice?at(board,ev.nextDevice):undefined;
        const a=ev.fromPort&&ports(dv).includes(ev.fromPort)?portCoords(dv,ev.fromPort):nodeCoords(dv);
        const b2=nd?(ev.toPort&&ports(nd).includes(ev.toPort)?portCoords(nd,ev.toPort):nodeCoords(nd)):a;
        const col=PDU_COLOR[ev.kind]??'#d9479a',dur=simMode==='simulation'?.55:.01;
        return <g key={ev.seq} className={`pdu-env act-${ev.action}`} pointerEvents="none"><animateMotion dur={`${dur}s`} fill="freeze" path={`M${a[0]} ${a[1]-14} L${b2[0]} ${b2[1]-14}`}/>
         <g transform={`scale(${Math.max(1,22/(18*kScale)).toFixed(2)})`}><rect x="-9" y="-6.5" width="18" height="13" rx="2" fill={col} stroke="#fff" strokeWidth="1.2"/><path d="M-9 -6 L0 1 L9 -6" fill="none" stroke="#fff" strokeWidth="1.2"/>{ev.action==='drop'&&<path d="M-7 -7 L7 7 M7 -7 L-7 7" stroke="#d23b3b" strokeWidth="2.6"/>}<text y="-9" textAnchor="middle" className="env-kind">{ev.kind}</text></g></g>;})()}
       {pduFrom&&at(board,pduFrom)&&(()=>{const [px,py]=nodeCoords(at(board,pduFrom)!);return <circle cx={px} cy={py} r="30" className="pdu-src-ring" pointerEvents="none"/>;})()}
       {marquee&&<rect className={`marquee ${marquee.x1>=marquee.x0?'mq-window':'mq-crossing'} mq-${marquee.op??'replace'}`} x={Math.min(marquee.x0,marquee.x1)} y={Math.min(marquee.y0,marquee.y1)} width={Math.abs(marquee.x1-marquee.x0)} height={Math.abs(marquee.y1-marquee.y0)}/>}
       {/* Service plane: console cables (dashed) and power cords between their service ports. */}
       {(()=>{svcLaneUse.clear();return null;})()}
       {view!=='network'&&svcCords()}
       {show2D&&lod>=2&&view==='network'&&board.cables.slice(0,60).map(c=>{const da=at(board,c.a.device),db=at(board,c.b.device);if(!da||!db||!ports(da).includes(c.a.port)||!ports(db).includes(c.b.port))return null;const [la,lb]=cableEndLabels(board,c);const fs=Math.max(2.4,7/kScale);
        return <g key={'el'+c.id} className="cable-end-labels" pointerEvents="none">{([[portCoords(da,c.a.port),la],[portCoords(db,c.b.port),lb]] as [[number,number],string][]).map(([[x,y],t],k)=><g key={k} transform={`translate(${x} ${y+fs*2.4})`}><rect x={-t.length*fs*.3-2} y={-fs*.9} width={t.length*fs*.6+4} height={fs*1.5} rx={fs*.3}/><text textAnchor="middle" y={fs*.25} style={{fontSize:`${fs.toFixed(2)}px`}}>{t}</text></g>)}</g>;})}
       {view==='dc'&&<g ref={dcTraceOverlay} className="dc-trace-overlay" pointerEvents="none"/>}
       {show2D&&runTrace&&(()=>{const ends:[{device:string;port:string},string][]=[[runTrace.start,cableEndLabels(board,runTrace.hops[0].cable)[0]],[runTrace.end,cableEndLabels(board,runTrace.hops[runTrace.hops.length-1].cable)[1]]];const fs=Math.max(7,11/Math.max(.3,kScale));
        return <g className="trace-flags" pointerEvents="none">{ends.map(([e,t],k)=>{const d=at(board,e.device);if(!d||!ports(d).includes(e.port))return null;const [x,y]=portCoords(d,e.port);return <g key={k} transform={`translate(${x} ${y})`}><circle r={Math.min(fs*.7,3.2)} className="trace-end"/>{/* v49: a small end marker on the port (no ring bigger than the jack) */}<g transform={`translate(0 ${-fs*2})`}><rect x={-t.length*fs*.31-4} y={-fs} width={t.length*fs*.62+8} height={fs*1.5} rx={fs*.35}/><text textAnchor="middle" y={fs*.2} style={{fontSize:`${fs.toFixed(1)}px`}}>{t}</text></g></g>;})}</g>;})()}
       {show2D&&walkTarget?.kind==='port'&&walkDev&&ports(walkDev).includes(String(walkTarget.slot))&&(()=>{const [x,y]=portCoords(walkDev,String(walkTarget.slot));return <g className="walk-ring" pointerEvents="none" transform={`translate(${x} ${y})`}><circle r={Math.max(9,16/Math.max(.4,kScale))}/><circle className="pulse" r={Math.max(9,16/Math.max(.4,kScale))}/></g>;})()}
       {view==='dc'&&walkTarget?.kind==='rack-u'&&(()=>{const i=board.racks.findIndex(r=>r.id===walkTarget.rack),r=board.racks[i];if(!r||!walkTarget.u)return null;const h=Math.max(1,walkDev?deviceUnits(walkDev):1),U_H=uhOf(r),y0=RACK_TOP+(r.units-(walkTarget.u+h-1))*U_H;return <g className="walk-band" pointerEvents="none"><rect x={rackX0(r,i)+RAIL} y={y0} width={fwOf(r)} height={h*U_H}/><text x={rackX0(r,i)-6} y={y0+h*U_H/2+4} textAnchor="end">{`U${walkTarget.u}${h>1?`–U${walkTarget.u+h-1}`:''}`}</text></g>;})()}
       {show2D&&<LinkFxLayer items={linkFxItems} gone={unplugItems} reduce={reduceMotion} scale={kScale}/>}
      </svg>))(mapBoard)}
      {/* v33 (B12): the empty-state hint is HTML at a fixed readable size, not SVG text that shrinks with the map */}
      {/* v33 final (F6/P2): the DC empty state is HTML at a readable size — SVG text shrank to ~5 px with gear on the bench */}
      {show2D&&view==='dc'&&!dcFloor&&!board.racks.length&&<div className="empty-workbench-html dc-start-html" aria-live="polite"><strong>Build a rack the way it's done on site</strong>
       <ol>{['Rack: + Rack (42U) — level, bolt, bond to ground','Power: PDU A and PDU B before any gear','Mount: heaviest lowest, on a green slot','Cable: through the managers; label both ends'].map((t,i)=><li key={i}>{t}</li>)}</ol>
       {board.devices.length>0&&<span>{`This board has no racks yet: its ${board.devices.length} device${board.devices.length>1?'s wait':' waits'} on the staging bench — or load a data-center lab.`}</span>}</div>}
      {show2D&&board.devices.length===0&&view==='network'&&!careerOpen&&!typedHow&&!buildHow/* v37 UX-8 / v40: one first-run surface at a time — a lesson or guide owns the empty map */&&<div className="empty-workbench-html" aria-live="polite"><strong>Add your first device</strong><span className="ew-fine">Drag (or tap) gear from the tray · drag between port dots to cable · click anything to configure</span><span className="ew-touch">Tap a tile in the tray to add it · tap two ports to cable · tap anything to configure</span><span className="ew-actions"><button type="button" onClick={()=>loadLab('routing')}>Load a starter lab</button></span></div>}
      {/* v34: while a Config form is open the teaching card sits in the toast area over the map, never over the form */}
      {teach&&focusCard&&inspTab==='config'&&<TeachingToast key={teach.n} card={teach.card} level={level} autoQuiz={teach.quiz} seed={teach.n} onClose={()=>setTeach(null)} onTry={tryTeach}/>}
      {/* v32: the carried cable draws on its own small layer above the map — moving it repaints only this layer, never the 10–30k-node map */}
      {show2D&&(pendingCable?.from&&cablePt||wireDrag||magSnap)&&<svg className="carry-layer" viewBox={`${cam2d.x} ${cam2d.y} ${vw} ${vh}`} aria-hidden="true">
       {magSnap&&<rect className="dnd-mag-ring" x={magSnap.cx-magSnap.w/2} y={magSnap.cy-magSnap.h/2} width={magSnap.w} height={magSnap.h} rx=".8"/>}
       {pendingCable?.from&&cablePt&&(()=>{const f=at(board,pendingCable.from.device);if(!f)return null;const [fx,fy]=portCoords(f,pendingCable.from.port),h=heldCablePath(pendingCable.type,[fx,fy],[cablePt.x,cablePt.y]);return <path className={`wire-rubber held dnd-held cable-route cable-${pendingCable.type==='sfp28-dac'?'dac':pendingCable.type==='os2-lc-lc'?'os2':pendingCable.type.startsWith('cat')?'copper':'fiber'}`} data-held-sag={h.sag.toFixed(0)} d={h.d} style={{stroke:h.color,strokeWidth:`${Math.max(3,h.width)}px`}}/>;})()}
       {wireDrag&&(()=>{const f=at(board,wireDrag.from.device);if(!f)return null;const wt=wireDrag.type??wireType(f,wireDrag.from.port);const [fx,fy]=portCoords(f,wireDrag.from.port),h=heldCablePath(wt,[fx,fy],[wireDrag.x,wireDrag.y]);return <path className="wire-rubber held dnd-held" d={h.d} style={{stroke:h.color,strokeWidth:`${Math.max(3,h.width)}px`}}/>;})()}
      </svg>}
      {hoverSummary2d}{portTip}<span className={portTip?'tb-yield':undefined} style={{display:'contents'}}>{selToolbar}</span>{welcomeCard}{firstRunCoach}{ladderCard}{!typedHow&&!buildHow?checkEl:null}<PinnedPortCards board={board} rt={rt} onAction={portAction}/> {/* v40: the device action bar yields while a port card is open (QA40 P0); P pins a card */}
      {teach&&!board.liveOps&&!chassisOpen&&!focusCard&&!dndCoach&&!walk&&!firstRunCoach&&<TeachingToast key={teach.n} shift={guideOpen||plannerOpen||historyOpen||Boolean(osiOpen)} card={teach.card} level={level} autoQuiz={teach.quiz} seed={teach.n} onClose={()=>setTeach(null)} onTry={tryTeach}/>}
      {freeCarry&&(()=>{const m=cableMech(freeCarry.type),tail=heldCablePath(freeCarry.type,[2,18],[-64,120],.25);return <div className={`dnd-carry-free cable-ghost${freeCarry.snapped?' is-snapped':''}`} style={{left:freeCarry.x,top:freeCarry.y}} aria-hidden="true">
        <svg className="dnd-carry-tail" width="120" height="140" viewBox="-80 0 120 140"><path d={tail.d} style={{stroke:m.color,strokeWidth:`${Math.max(2.6,tail.width)}px`}}/></svg>
        <div className="dnd-carry-headonly"><ConnectorHead family={m.connector} color={m.color} scale={1.15} seated={Boolean(freeCarry.snapped)}/></div><span className="dnd-carry-chip">{freeCarry.snapped&&freeCarry.snapLabel?`${freeCarry.snapLabel} · Fits`:CABLE_TYPES[freeCarry.type].label}</span></div>;})()}
      {!freeCarry&&carryAt&&<div className={`dnd-carry-head${carryAt.snapped?' is-snapped':''}`} style={{left:carryAt.x,top:carryAt.y}} aria-hidden="true"><ConnectorHead family={cableMech(carryAt.type).connector} color={cableMech(carryAt.type).color} scale={Math.max(.9,Math.min(1.8,kScale*1.25))} seated={Boolean(carryAt.snapped)}/>{carryAt.snapped&&carryAt.snapLabel&&<span className="dnd-snap-chip">{carryAt.snapLabel} · Fits</span>}</div>}
      {ghost&&(()=>{const dv=libDevice(ghost.item),ps=panelSpec(dv),zr=view==='dc'&&isZeroUDev(dv)?board.racks[0]:undefined,zk=zr?zeroUScale2(zr,dv):null,w=zk?ps.w*zk[0]*kScale:Math.max(60,ps.w*kScale),h=zk?(ps.h||600)*zk[1]*kScale:Math.max(16,ps.h*kScale),inMap=ghost.x>=0&&ghost.y>=0&&ghost.x<=mapSize.w&&ghost.y<=mapSize.h,full=board.devices.length>=MAX_DEVICES,bad=!inMap||full;
        return <div ref={ghostEl} className={`palette-ghost dnd-device-ghost${bad?' is-bad':' is-ok'}${ghost.kb?' is-kb':''}${zk?' is-zerou':''}`} data-ghost-scale={kScale.toFixed(2)} style={{left:ghost.x,top:ghost.y}} aria-hidden="true"><div className="dnd-ghost-panel" style={{width:w,height:h}}><PanelPreview kind={ghost.item.kind} model={ghost.item.model}/></div><span>{ghost.item.label}{view!=='dc'?` · ${full?`limit of ${MAX_DEVICES} devices reached`:inMap?'release to place':'drop on the map'}`:''}{ghost.kb?' · arrows move · Enter places · Esc cancels':''}</span></div>;})()}
      {whyTag}
      {opticsTray&&show2D&&<OpticsTray items={trayOptics} onClose={()=>setOpticsTray(false)} onCancel={()=>{setHeldOptic(null);setOptTarget('');}}
        onStart={(k)=>{setHeldOptic(k);setOptTarget('');showCoach('optic',COACH_TEXT.optic.title,COACH_TEXT.optic.body,{action:'seat-optic'});}}
        onMove={(cx,cy)=>{const r=mapStage.current?.getBoundingClientRect();if(r&&opticGhost.current){opticGhost.current.style.left=`${cx-r.left}px`;opticGhost.current.style.top=`${cy-r.top}px`;}const e=portUnder(cx,cy),k=e?`${e.device}:${e.port}`:'';if(k!==optTarget)setOptTarget(k);}}
        onDrop={(cx,cy)=>{const kind=heldOptic;setHeldOptic(null);setOptTarget('');if(!kind)return;const e=portUnder(cx,cy);if(!e){note(`${kind} optic put back in the tray.`);return;}const dv=at(board,e.device);if(!dv)return;const f=opticFit(dv,e.port,kind);if(!f.ok){note(f.why);setPortFlash({e,why:f.why,n:Date.now()});return;}opticSwap(dv,e.port,kind,true,trayBrand==='host'?undefined:modulesForKind(kind,panelSpec(dv).brand).find(m=>m.brand===trayBrand)?.pn);}}
        brand={trayBrand} onBrand={setTrayBrand}/>}
      {heldOptic&&(opticsTray||opticDragging)&&<div ref={opticGhost} className="dnd-optic-ghost" aria-hidden="true"><OpticGlyph o={trayOptics.find(o=>o.kind===heldOptic)??{kind:heldOptic,label:heldOptic,part:heldOptic,color:'#'+(((opticSpec(heldOptic) as {color?:number}|undefined)?.color)??0xe5e7eb).toString(16).padStart(6,'0'),latch:'bail',wide:false}} scale={Math.max(.8,Math.min(2,kScale*1.4))}/></div>}
      {heldOptic&&optTarget&&(()=>{const i=optTarget.lastIndexOf(':'),dv=at(board,optTarget.slice(0,i)),pt=optTarget.slice(i+1);if(!dv||!ports(dv).includes(pt))return null;const f=opticFit(dv,pt,heldOptic),[px,py]=toScreen(...portCoords(dv,pt));return <div className={`dnd-why${f.ok?' ok':' bad'}`} role="tooltip" style={{left:px,top:py+14}}>{f.why}</div>;})()}
      {show2D&&!chassisOpen&&!worldMode&&!diagramShown&&!floorMode&&(()=>{
       let minX=0,maxX=BASE_W,minY=0,maxY=BASE_H;
       if(view==='dc'&&board.racks.length){
        minX=Infinity;maxX=-Infinity;minY=Infinity;maxY=-Infinity;
        board.racks.forEach((r,i)=>{const x0=rackX0(r,i),w=fwOf(r)+RAIL*2,h=r.units*uhOf(r);minX=Math.min(minX,x0-60);maxX=Math.max(maxX,x0+w+60);minY=Math.min(minY,RACK_TOP-60);maxY=Math.max(maxY,RACK_TOP+h+80);});
       }else if(board.devices.length){
        minX=Infinity;maxX=-Infinity;minY=Infinity;maxY=-Infinity;
        for(const d of board.devices){const [cx,cy]=nodeCoords(d),ps=panelSpec(d);minX=Math.min(minX,cx-ps.w/2-60);maxX=Math.max(maxX,cx+ps.w/2+60);minY=Math.min(minY,cy-ps.h/2-60);maxY=Math.max(maxY,cy+ps.h/2+60);}
       }
       if(!Number.isFinite(minX)){minX=0;maxX=BASE_W;minY=0;maxY=BASE_H;}
       const cur=camNow();
       return <CanvasScrollbars label={view==='dc'?'Data center racks':'Network map'} bounds={{minX,maxX,minY,maxY}} viewX={cur.x} viewY={cur.y} viewW={BASE_W/cur.zoom} viewH={BASE_H/cur.zoom} leftInset={56} onScrollTo={(x,y)=>{const c=camNow();clearLive();setCam2d({zoom:c.zoom,x:Number(x.toFixed(1)),y:Number(y.toFixed(1))});}}/>;
      })()}
      {show2D&&!chassisOpen&&benchEl}
      {walk&&walkProc&&<WalkCard title={walkProc.title} step={walkProc.steps[walk.i]?.text??''} index={walk.i} total={walkProc.steps.length} targetText={walkTargetText} done={walkDone} canCheck={walkCanCheck} onBack={()=>setWalk(w=>w&&{...w,i:Math.max(0,w.i-1)})} onNext={()=>setWalk(w=>{if(!w)return w;const ticks=[...(w.ticks??[])];ticks[w.i]=true;if(w.i>=(walkProc.steps.length-1)){const steps=walkProc.steps.map((_,k)=>Boolean(ticks[k]));setProgressRaw(cur=>{const n=recordWalkthrough(cur as CareerProgress,w.procId,steps,walkProc.steps.length) as Progress;saveProgress(n);return n;});note(`Walkthrough complete: ${walkProc.title}. Recorded on your career path.`);return null;}return {...w,i:w.i+1,ticks};})} onShow={walkShow} onClose={()=>setWalk(null)}/>}
      {show2D&&runTrace&&!swapJob&&!pendingCable&&!wireDrag&&!cableGhost&&!heldOptic&&<TraceCard compact={!traceFull} onExpand={()=>setTraceFull(true)} board={board} run={runTrace} label={e=>endpointLabel(board,e)} lengthOf={id=>{const c=board.cables.find(x=>x.id===id);return c?runLengthLabel(runLength(board,c)).text:'';}} status={id=>{const c=board.cables.find(x=>x.id===id);return c?linkDetail(board,c):{up:false,reason:'removed'};}} endLabels={id=>{const c=board.cables.find(x=>x.id===id);return c?cableEndLabels(board,c):['',''];}} onClose={()=>setTraceId('')} onFocus={e=>inspectPort(e)} {...(view==='dc'?{onRouteDrag:routeDragStart,managers:board.devices.filter(d=>/^hcm-/.test(d.modelKey??'')&&d.rack&&runTrace.hops.some(h=>[h.from.device,h.to.device].some(id=>at(board,id)?.rack===d.rack))).map(d=>({id:d.id,name:`${d.name} (${board.racks.find(r=>r.id===d.rack)?.name??''} U${d.unit})`})),onRouteVia:(cid:string,mid:string)=>setRouteVia(cid,mid),routeVia:(cid:string)=>((board.cables.find(c=>c.id===cid) as {routeVia?:string[]}|undefined)?.routeVia??[]).map(id=>at(board,id)?.name).filter(Boolean).join(', ')}:{})}/>}
      {dndCoach&&!walk&&!(buildGuide||careerOpen||failOpen||guideOpen)&&<CoachMark title={dndCoach.title} body={dndCoach.body} cancel={pendingCable?{label:`Put ${CABLE_TYPES[pendingCable.type].label} back (Esc)`,run:()=>{setPendingCable(null);setCablePt(null);note('Cable put back in the tray.');}}:undefined} onClose={()=>setDndCoach(null)} onMore={dndCoach.procId?()=>{openProcedures(dndCoach.procId);setDndCoach(null);}:undefined} onWalk={dndCoach.procId&&(STEP_TARGETS[dndCoach.procId]||WALK_BUILTIN[dndCoach.procId])?()=>startWalk(dndCoach.procId!):undefined}/>}
      {procOpen&&!careerOpen&&!failOpen&&<div className="dnd-proc-host" role="dialog" aria-label="Procedures" onPointerDown={e=>e.stopPropagation()}><ProcedureLibrary board={board} device={focusDevice} initialId={procOpen.id} onClose={()=>setProcOpen(null)} {...({onWalk:(id:string)=>startWalk(id)} as object)}/></div>}
     </div>
    )}

    {(!show2D||chassisOpen)&&<ViewCube host={canvasRef.current} label={chassisOpen?'Chassis':view==='dc'?'Rack':'Bench'}/>}
    {!chassisOpen&&!floorMode&&wsWrap('rail',<ToolRail mode={toolMode} setMode={chooseTool} forceOpen={tourOpen} actions={[
     {id:'zin',label:'Zoom in',icon:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M8 11h6M11 8v6',run:()=>zoomMap(1.2),hidden:!show2D},
     {id:'zout',label:'Zoom out',icon:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M8 11h6',run:()=>zoomMap(.83),hidden:!show2D},
     {id:'fit',label:'Fit map',key:altKey('0'),icon:'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',run:fitMap,hidden:!show2D},
     {id:'tidy',label:'Tidy layout',icon:'M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v4H4zM14 15h6v4h-6z',run:()=>tidyLayout(),hidden:!(show2D&&view==='network'&&board.devices.length>1)},
     {id:'undo',label:'Undo layout',icon:'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',run:()=>{if(layoutUndo){setBoard(layoutUndo);setLayoutUndo(null);note('Layout restored.');}},hidden:!layoutUndo},
     {id:'search',label:'Search devices, ports, actions',key:'Ctrl/⌘ K',icon:'M9 9V6.5A2.5 2.5 0 1 0 6.5 9H9zm0 0h6m-6 0v6m6-6V6.5A2.5 2.5 0 1 1 17.5 9H15zm0 0v6m0 0h2.5a2.5 2.5 0 1 1-2.5 2.5V15zm0 0H9m0 0v2.5A2.5 2.5 0 1 1 6.5 15H9z',run:()=>setPaletteOpen(true)},
     {id:'health',label:`Health check${analysis.checking?' · checking…':healthCount?` · ${healthCount} problem${healthCount===1?'':'s'}`:''}`,key:altKey('K'),icon:'M12 21s-7-4.5-9.5-9A5 5 0 0 1 12 6a5 5 0 0 1 9.5 6C19 16.5 12 21 12 21zM8 12h2l1-2 2 4 1-2h2',badge:healthCount,run:()=>{setAssistTab('health');setPlannerOpen(true);}},
     {id:'planner',label:'Assistant',key:altKey('L'),icon:'M4 6h16M4 12h10M4 18h6M17 14l3 3-3 3',run:()=>setPlannerOpen(o=>!o)},
     {id:'osi',label:'OSI layers',key:altKey('O'),icon:'M4 4h16v3H4zM4 10.5h16v3H4zM4 17h16v3H4z',run:()=>setOsiOpen(o=>o?null:{from:sel?.id})},
     {id:'traffic',label:'Traffic generator',key:altKey('T'),icon:'M3 12h4l3-8 4 16 3-8h4',run:()=>setTrafficOpen(o=>!o)},
     {id:'exercises',label:'Guided exercises',key:altKey('G'),icon:'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5M22 9v6',run:()=>{if(guideOpen)setGuideOpen(false);else openExercisePanel();}},
     {id:'help',label:'Keyboard shortcuts',key:'?',icon:'M12 18h.01M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7v.5',run:()=>setHelpOpen(true)},
    ]}/>)}
    {board.place&&placeUi!=='closed'&&!missionRef&&!howto&&!howtoOpen&&!bootcampOpen&&!learnHost&&!buildGuide&&!chassisOpen&&<PlacePanel key={`${boardGen}`} board={board} in3D={worldMode} folded={placeUi==='folded'} initialHandsOn={placeHandsOn} onFold={f=>setPlaceUi(f?'folded':'open')} onClose={()=>setPlaceUi('closed')}
     onOpenCli={id=>openCLI(id)} onOpenConfig={id=>{select(id);setFocus({kind:'device',id});setInspTab('config');setLiveOpen(false);}} onLoadIntoPaste={openPasteFor} onRunLines={(id,ls)=>runCommands({device:id,lines:ls})}
     onBoard={(b,m)=>{const grew=b.devices.length>board.devices.length;update(b,m);if(grew&&!worldModeRef.current)window.setTimeout(()=>fitRef.current(),160);}} onView={v=>{if(v==='world')setWorldIn3D(true);else{setNet3d(false);setDiagramOn(false);}onNavigate?.(v);if(v==='network'){let n=0;const h=window.setInterval(()=>{if(++n>60){window.clearInterval(h);return;}if(worldModeRef.current||!document.querySelector('main.builder svg.builder-diagram'))return;window.clearInterval(h);window.setTimeout(()=>fitRef.current(),150);},100);} /* the map mounts after the 3D city has gone */}}/>}
    {board.bootcamp&&bootcampUi!=='closed'&&!missionRef&&!howto&&!howtoOpen&&!bootcampOpen&&!learnHost&&!buildGuide&&!chassisOpen&&<BootcampPanel key={`bc-${boardGen}`} board={board} folded={bootcampUi==='folded'} onFold={f=>{setBootcampUi(f?'folded':'open');if(!f)refitIfUnmoved();}} onBoard={(b,m)=>update(b,m)} onOpenLobby={()=>setBootcampOpen(true)} onClose={()=>setBootcampUi('closed')} onOpenCli={id=>openCLI(id)} onLoadIntoPaste={openPasteFor} onRunLines={(id,ls)=>runCommands({device:id,lines:ls})}/>}
    {bulkFor&&<BulkAddDialog board={board} hub={bulkFor.hub} onClose={()=>setBulkFor(null)} onDone={(r,hub)=>{setBulkFor(null);update(r.board,r.message);setMulti([]);if(!worldModeRef.current&&view==='network')window.setTimeout(()=>fitRef.current([hub,...r.ids]),120);}}/>}
    {askOpen&&<DialogShell label="Can it get there?" onClose={()=>setAskOpen(false)}><div className="ask-dlg"><AskBox board={board} onShow={a=>{setAskOpen(false);if(a.path.length>1)void tour.focusPath(a.path,{blocked:!a.yes});}}/></div></DialogShell>}
    {missionRef&&!chassisOpen&&<>
     {missionFolded&&<aside className="guide2 g2-dock g2-collapsed mission-rail" aria-label="Mission guide"><button type="button" className="g2-rail" aria-label={`Expand mission: ${missionRef.title??missionRef.id}`} title="Expand mission guide" onClick={()=>setMissionFolded(false)}><span className="g2-rail-title">Mission · {missionRef.title??missionRef.id}</span></button></aside>}
     <aside className="guide2 mission-host" hidden={missionFolded} aria-label="Mission guide" onClickCapture={e=>{const t=(e.target as HTMLElement).closest('button');if(t&&/^(Next|Back|End the tour|Walk me through)/.test((t.textContent||'').trim()))clearPulse();
      const lv=t?.closest('.msn-levels');if(t&&lv){const i=[...lv.querySelectorAll('[role=radio]')].indexOf(t);const g=(['guided','hints','solo'] as const)[i];if(g)try{localStorage.setItem('atlas.mission.guidance',g);}catch{/* private mode */}}}}>{(()=>{const vs=missionList().find(m=>m.id===missionRef.id)?.vendors??[];return vs.length>1?<div className="msn-vendor" role="group" aria-label="Vendor"><span>Build it with</span>{vs.length<=3?vs.map(v=><button key={v.id} type="button" aria-pressed={(missionRef.vendor??vs[0].id)===v.id} onClick={()=>setMissionRef({...missionRef,vendor:v.id})}>{v.label}</button>):<select aria-label="Build it with" value={missionRef.vendor??vs[0].id} onChange={e=>setMissionRef({...missionRef,vendor:e.target.value})}>{vs.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}</select>/* v49: many variants → one compact picker */}</div>:null;})()}<MissionGuide key={`${missionRef.id}:${missionRef.vendor??''}`} board={board} level={level} mission={missionRef} cliErrorCount={cliErrs} guidance={missionGuidance()}
      onMistake={(id,lesson)=>setProgressRaw(cur=>{const c=cur as LearnProgress&{learn?:{academy?:AcademyProgress}};const a0=c.learn?.academy;const a=logMistake({...emptyAcademy(),...(a0??{}),journal:a0?.journal??[]} as AcademyProgress,id,lesson); /* a learner with no Academy history yet starts from an empty journal */const n={...c,learn:{...(c.learn??{}),academy:a}} as unknown as Progress;saveProgress(n);return n;})}
      onBoard={(b,m)=>{const fresh=b.devices.length!==board.devices.length||b.devices.some((d,i)=>board.devices[i]?.id!==d.id);update(b,m);if(fresh)window.setTimeout(()=>fitRef.current(),160);}} onType={(d,l)=>guideTypeCli(d,l)} onDoIt={t=>note(`Mission step done: ${t}`)} onClose={()=>{setMissionFolded(false);setMissionRef(null);}}
      onShow={t=>{if(t&&typeof t==='object'&&'ids' in t&&Array.isArray((t as {ids:string[]}).ids)){const x=t as {kind:'devices'|'path'|'building';ids:string[]};
        /* through the shared tour: the 3D bench / World springs its camera when it is the visible view, else the 2D map frames it */
        const ids=x.ids.filter(Boolean);if(!ids.length)return;
        const sites=[...new Set(ids.map(id=>at(board,id)?.site).filter((v):v is string=>Boolean(v)))];
        if(x.kind==='building')void tour.focusBuilding(ids[0]);
        else if(x.kind==='path')void tour.focusPath(ids);
        else if(ids.length===1)void tour.focusDevice(ids[0]);
        /* several devices: in one building → frame the building in the city; else frame them all (2D/3D) or their route (World) */
        else if(worldModeRef.current&&sites.length===1)void tour.focusBuilding(sites[0]);else void tour.focusPath(ids);
        return;}
       void showTarget(t as GuideTarget,{...guideHosts,avoid:()=>document.querySelector('.mission-host:not([hidden])')?.getBoundingClientRect()??null});}}/></aside>
    </>}
    {typedHow&&!missionRef&&!chassisOpen&&<GuidePanel2 fit={{onModule:(end,type,peer)=>openPicker({end,type,peer}),onCable:takeCable}} collapseSignal={guideCollapse} extra={checkEl} key={typedHow.id} label={String(typedHow.id).startsWith('day1-')?'Day one':'How-to'} howTo={typedHow} board={board} level={level} onBoard={(nb,m)=>update(nb,m)} onClose={()=>{setHowto(null);setDcShow(null);}} hosts={guideHosts} openCli={guideOpenCli} onLoadIntoPaste={openPasteFor} runCheck={st=>runGuideCheck(board,st,rt)} onTypeCli={guideTypeCli} resetToken={howto??undefined} completion={<GuideCompleteCard card={guideCompletion(typedHow,progress as LearnProgress)} onNext={it=>openLadderItem(it)} onRepeat={()=>{const hid=String(typedHow.id);if(hid.startsWith('day1-'))openLadderItem({id:`dayone:${hid.slice(5)}`,kind:'dayone',ref:hid.slice(5),title:typedHow.title});else if(hid.startsWith('dc-build-'))startDcGuide(typedHow.mode);else if((typedHow as {scenario?:string}).scenario)startHowTo(String((typedHow as {scenario?:string}).scenario) as Parameters<typeof startHowTo>[0],typedHow.mode,(howto as {vendor?:HowToVendor}|null)?.vendor);}} onBack={()=>{setHowto(null);setLearnHost('path');}}/>} onComplete={()=>{const hid=String(typedHow.id);if(hid.startsWith('day1-'))learnDone('dayOne',hid.slice(5));else if((typedHow as {scenario?:string}).scenario)learnDone('howtos',String((typedHow as {scenario?:string}).scenario));note(`${typedHow.title}: every step checks out.`);}}/>}
    {/* v38: planner builds and career levels run in the same panel; "Do it for me" types into the device's own CLI, career credit follows the guide's progress */}
    {!howto&&!missionRef&&buildHow&&buildGuide&&!chassisOpen&&!careerOpen&&!failOpen&&!procOpen&&!walk&&<GuidePanel2 fit={{onModule:(end,type,peer)=>openPicker({end,type,peer}),onCable:takeCable}} collapseSignal={guideCollapse} extra={checkEl} key={buildHow.id} label={(progress as CareerProgress).career?.current?'Career level':'Build guide'} howTo={buildHow} board={board} level={level} onBoard={(nb,m)=>update(nb,m)} onClose={()=>setGuide(null)} hosts={guideHosts} openCli={guideOpenCli}
      runCheck={st=>{const i=Number(st.id.slice(1)),bs=buildGuide.steps[i];return bs&&isVerifyStep(bs)?runVerify(board,bs,i,rt):undefined;}}
      resetToken={buildGuide} onScore={sc=>{guideAssist.current={assistedSteps:sc.assistedSteps,totalSteps:sc.totalSteps,verified:sc.verified};}}/>}
    {(guideOpen&&exState||guideHidden||howto||buildGuide||Boolean(board.bootcamp&&bootcampUi!=='closed')||Boolean(board.liveOps))?null:guide /* v38 QA P1-8 + v84: suppress learning guide card in Live Ops mode */}
    {guideOpen&&!exState?.fresh&&!chassisOpen&&<LabGuide board={board} rt={rt} state={exState} setState={s=>{setExState(s?{...s,open:true}:null);}} onStart={startExercise} onRunSolution={runSolution} onFocus={exerciseFocus} onApplyBoard={(nb,msg)=>update(nb,msg)} onTask={setExTask} onProgress={recordProgress} checkYourself={ex=>examItemsForExercise(ex).length} onCheckYourself={ex=>{requestExamFocus({topics:[],itemIds:examItemsForExercise(ex),label:`After the exercise: ${ex.title}`});onNavigate?.('exams');}} in3D={!show2D} onShow3D={tk=>{const again=!show2D&&exTask?.id===tk.id&&!exZoom;setExZoom(again);setExTask(tk);if(view==='network')setNet3d(true);else setThree(true);note(again?`3D close-up: ${tk.title} (click again to frame the whole device)`:`3D: ${tk.title} — click Focus in 3D again for a close-up`);}} onClose={()=>{setGuideOpen(false);if(exState)setExState({...exState,open:false});}}/>}
    {trafficOpen&&!chassisOpen&&<TrafficPanel board={board} flows={flows} setFlows={setFlows} running={trafficOn} setRunning={on=>{setTrafficOn(on);note(on?'Traffic running: cables show load (green → red) and every port counter reflects it.':'Traffic stopped.');}} result={traffic} onClose={()=>setTrafficOpen(false)} onShowPath={c=>setHighlight(c)}/>}
    {inspectId&&at(board,inspectId)&&<InspectPanel board={board} device={at(board,inspectId)!} rt={rt} onClose={()=>setInspectId('')}/>}
    {!show2D&&!typedHow&&!buildHow?checkEl:null /* v41: Check stays open (and its path drawn) in 3D */}
    {!show2D&&!chassisOpen&&!worldMode?selBar(true):null}
    {!show2D&&<PinnedPortCards board={board} rt={rt} onAction={portAction}/> /* v46: pinned port cards in 3D (P on a hovered port, or double-click a port to fly in) */}
    {port3d&&(!show2D||chassisOpen||(view==='dc'&&dcFloor))&&!quietTips?(()=>{const hd=at(board,port3d.device),sec=canvasRef.current?.getBoundingClientRect();if(!hd||!sec||!ports(hd).includes(port3d.port))return null;
     return <div className="port3d-layer" aria-live="polite"><PortCardTip board={board} device={hd} port={port3d.port} rt={rt} anchor={{x:port3d.rect.x-sec.left,y:port3d.rect.y-sec.top,w:port3d.rect.w,h:port3d.rect.h}} bounds={{w:sec.width,h:sec.height}}/></div>;})():hoverSummary3d}
    {(!show2D||diagramShown||(view==='dc'&&!dcFloor&&three))&&!chassisOpen&&(pinCable||(!show2D&&cable3d&&!port3d&&!quietTips))?(()=>{const sec=canvasRef.current?.getBoundingClientRect();const c=pinCable??cable3d!;if(!sec||![...board.cables,...serviceCables(board)].some(x=>x.id===c.id))return null;
     const pt=c.pt?{x:c.pt.x-sec.left,y:c.pt.y-sec.top}:{x:sec.width*.5,y:sec.height*.4};
     const onAct=(id:string,a:CableAction|{kind:'replug-start';end:'a'|'b'}|{kind:'remove'})=>{
      if(a.kind==='replug-start'){setReplug(r=>r===a.end?null:a.end);setCableMsg('');return;}
      if(a.kind==='remove'){
       removeSelection([],[id]);
       setPinCable(null);setSelCables([]);setReplug(null);setCableMsg('');return;
      }
      if(a.kind==='trace'){setTraceN(n=>n+1);return;}
      const cb=[...board.cables,...serviceCables(board)].find(x=>x.id===id),r=applyCableAction(board,id,a,cablePlug());setCableMsg(r.reason);if(!r.board||r.board===board)return;update(r.board,r.reason);
      if(a.kind==='unplug'){setPinCable(null);setReplug(null);if(r.held&&cb?.type)setPendingCable({type:cb.type,from:r.held,original:cb});}};
     return <div className="port3d-layer cable3d-layer"><CableCard board={board} cableId={c.id} mode={pinCable?'pinned':'tip'} point={pt} bounds={{w:sec.width,h:sec.height}} replugEnd={pinCable?replug:null} message={pinCable?cableMsg:undefined} onAction={onAct} onClose={()=>{setPinCable(null);setSelCables([]);setReplug(null);setCableMsg('');}}/></div>;})():null}
    {paletteOpen&&<CommandPalette items={paletteItems} initial={paletteQuery} onClose={()=>{setPaletteOpen(false);setPaletteQuery('');}}/>}
    <ExplainLayer board={board} rt={rt} level={level} deviceOf={()=>focusDevice?.id??(pick||undefined)} onType={(d,l)=>guideTypeCli(d,l)}/> {/* v43: Explain this — consoles, Events, toasts, status chips, errors */}
    {helpOpen&&<ShortcutsHelp context={diagramShown?'diagram':view==='dc'?(three||dcFloor?'3d':'dc'):net3d?'3d':'map'} onClose={()=>setHelpOpen(false)}/>}
    <Presence show={Boolean(plannerOpen&&!chassisOpen)}><PlannerPanel engine={engine} key={assistTab??'x'} initialTab={assistTab} board={board} rt={rt} progress={progress} onApply={(nb,m)=>update(nb,m)} onFocus={f=>exerciseFocus(f)} onRunCli={(dev,lines)=>runCommands({device:dev,lines})} onStartExercise={id=>{const ex=findEx(id);if(ex){setPlannerOpen(false);startExercise(ex);}}} onClose={()=>setPlannerOpen(false)} onAdd={(k,m)=>addDevice(k as Kind,undefined,m)} onAddSite={(plan,tier)=>{const kind=(tier==='data-center'||tier==='datacenter'?'datacenter':tier) as never;try{const r=importAsSiteDetailed(board,plan.board,kind);setPlannerOpen(false);update(r.board,`Added ${plan.title} to the world as a new site.${r.warnings?.length?' '+r.warnings.join(' '):''}`);onNavigate?.('world');}catch(e){note(`Could not add the site: ${(e as Error).message}`);}}} onBuild={plan=>{tidyNext.current=false;setPlannerOpen(false);setStep('test');replace(plan.board,`Built: ${plan.title}. ${plan.summary} Ctrl+Z (or File ▸ Restore previous workspace) brings back your previous workspace.`);if(plan.unconfigured&&plan.buildGuide?.length)setGuide({title:plan.title,steps:plan.buildGuide});setPdus([]);setSimEvents([]);setSimCursor(-1);rt.clearArp();window.setTimeout(()=>fitRef.current(),80);}}/></Presence>
    {hlOpen&&<HighlightSettings onClose={()=>setHlOpen(false)}/>}
    {diffFor&&at(board,diffFor)&&<ConfigDiffDialog device={at(board,diffFor)!} onClose={()=>setDiffFor('')} onSave={()=>{runCommands({device:diffFor,lines:['end','write memory']});setDiffFor('');}}/>}
    {portPick&&pendingCable&&!worldMode&&!chassisOpen&&(()=>{const ch=portChoices(board,portPick.device,{type:pendingCable.type,from:pendingCable.from});if(!ch)return null;
     return <PortChooser key={portPick.device+(pendingCable.from?'|2':'|1')} choices={ch} cableLabel={CABLE_TYPES[pendingCable.type].label} fromLabel={pendingCable.from?endpointLabel(board,pendingCable.from):undefined} at={{x:portPick.x,y:portPick.y}}
      onPick={port=>{setPortPick(null);cablePortClick({device:portPick.device,port});}} onClose={()=>setPortPick(null)}/>;})()}
    {handOpen&&!modPick&&!swapJob&&!chassisOpen&&<section className="byhand-resume" aria-label="Unfinished links"><p>Some links you were connecting by hand are still unplugged.</p><button type="button" className="primary" onClick={()=>update(restoreHand(board),'Put the remaining links back.')}>Put them back</button><button type="button" onClick={()=>update({...board,handLinks:board.handLinks?.map(h=>h.done?h:{...h,left:true as const})})}>Leave them out</button></section>}
    {modPick&&!swapJob&&!chassisOpen&&<ModulePicker board={board} req={modPick} onSeat={pickerSwap} onRemove={e=>pickerSwap(e,'empty')} onCable={plugFromPicker} onUnplug={unplug} onClose={()=>setModPick(null)} onLearn={()=>{setModPick(null);onNavigate?.('optics');}}/>}
    {links.length>0&&<WorkLinksOverlay links={links} names={id=>at(board,id)?.name??id}/>}
    {tourOpen&&<Tour onClose={closeTour}/>}
    {historyOpen&&<HistoryPanel past={hist.current.past} future={hist.current.future} onJump={jumpHistory} onClose={()=>setHistoryOpen(false)}/>}
    <Presence show={Boolean(howtoOpen&&!chassisOpen)}><div className={`path-host career-host sheet-${sheetSnap}`} style={pathHostStyle}>{sheetHandle}<HowToLibrary onStart={(id,mode,vendor)=>startHowTo(id,mode,vendor)} onStartPlace={(id,handsOn)=>openPlace(id,handsOn)} onStartDc={mode=>startDcGuide(mode)} onClose={()=>setHowtoOpen(false)}/></div></Presence>
    <Presence show={Boolean(bootcampOpen&&!chassisOpen)}><div className={`path-host career-host sheet-${sheetSnap}`} style={pathHostStyle}>{sheetHandle}<BootcampLobby activeBootcamp={board.bootcamp} onResume={()=>{setBootcampOpen(false);setBootcampUi('open');refitIfUnmoved();}} onStart={(trackId,modIdx)=>startBootcampTrack(trackId,modIdx)} onClose={()=>setBootcampOpen(false)}/></div></Presence>
    {liveImportTab&&<LiveImportDialog initialTab={liveImportTab} initialSiteName={board.liveOps?.siteName} onClose={()=>setLiveImportTab(null)} onApply={(nextBoard,msg)=>{setLiveImportTab(null);setHowtoOpen(false);setBootcampOpen(false);setLearnHost(null);setHowto(null);setGuide(null);setExState(null);replace(nextBoard,msg);setPdus([]);setSimEvents([]);setSimCursor(-1);rt.clearArp();ensureNetView();setNet3d(false);setDiagramOn(false);window.setTimeout(()=>fitRef.current(),160);}}/>}
    <Presence show={Boolean(learnHost&&!chassisOpen)}><div className={`path-host career-host learn-host-wrap${learnHost==='academy'||learnHost==='handbook'||learnHost==='drills'||learnHost==='coach'?' academy-host':''}${learnHost==='handbook'?' handbook-host':''} sheet-${sheetSnap}`} style={pathHostStyle}>{sheetHandle}
     {learnHost==='path'?<>{academyStrip}<LearnPath progress={progress as LearnProgress} onOpen={openLadderItem} onDrills={()=>setLearnHost('drills')} onCcna={()=>setLearnHost('coach','ccna')} onClose={()=>setLearnHost(null)}/></>
     :learnHost==='drills'?<DrillStudio key={drillEntry.run} initialDeck={drillEntry.deck} onClose={()=>setLearnHost(null)} onOpenLab={(lab:DrillLabLink)=>{if(lab.kind==='protolab'){setLearnHost('protolab',lab.ref);return;}if(lab.kind==='academy'){setLearnHost('academy');return;}openLadderItem({id:`${lab.kind}:${lab.ref}`,kind:lab.kind,ref:lab.ref,title:lab.label});}}/>
     :learnHost==='coach'?<AskCoach key={coachEntry.run} initialTab={coachEntry.tab} initialQuery={coachEntry.query} onTabChange={t=>setCoachEntry(v=>({...v,tab:t}))} onClose={()=>setLearnHost(null)}
       onOpenCcnaLab={(lab:CcnaLabItem)=>{if(lab.kind==='protolab'){setLearnHost('protolab',lab.ref);return;}if(lab.kind==='drills'){setLearnHost('drills',lab.ref);return;}openLadderItem({id:`${lab.kind}:${lab.ref}`,kind:lab.kind,ref:lab.ref,title:lab.label});}}
       onAction={(act:CoachAction)=>{
        if(act.kind==='protolab'){setLearnHost('protolab',act.ref);return;}
        if(act.kind==='drills'){setLearnHost('drills',act.ref);return;}
        if(act.kind==='dayone'||act.kind==='exercise'){openLadderItem({id:`${act.kind}:${act.ref}`,kind:act.kind,ref:act.ref,title:act.label});return;}
        if(act.kind==='build-home'||act.kind==='build-home-guided'){
         const tierObj=ALL_BUILD_TIERS.find(x=>x.id===act.tier as BuildTierId)??ALL_BUILD_TIERS[1];
         const base=defaultRequest(tierObj.planPreset.tier);
         const req={...base,users:tierObj.planPreset.users,wiredDevices:tierObj.planPreset.wired,wifi:tierObj.planPreset.wireless,voip:tierObj.planPreset.voip??false,cameras:tierObj.planPreset.cameras,servers:tierObj.planPreset.servers,redundancy:tierObj.planPreset.redundancy,vendor:tierObj.planPreset.vendor==='cisco'?'cisco':base.vendor};
         const uncfg=act.kind==='build-home-guided';
         try{
          const plan=planNetwork(req,{unconfigured:uncfg});
          tidyNext.current=false;setLearnHost(null);setHowto(null);setStep('test');
          replace(plan.board,`Built ${tierObj.title}: ${plan.summary} Ctrl+Z restores your previous workspace.`);
          if(uncfg&&plan.buildGuide?.length)setGuide({title:`${tierObj.title} — Guided Build`,steps:plan.buildGuide});
          setPdus([]);setSimEvents([]);setSimCursor(-1);rt.clearArp();window.setTimeout(()=>fitRef.current(),80);
         }catch(e){note(`Could not build that setup: ${(e as Error).message}`);}
        }
       }}/>
     :learnHost==='handbook'?<HandbookPanel onLink={openHbLink} initial={hbCard} level={level==='intermediate'?'intermediate':level==='expert'?'expert':'beginner'} onClose={()=>setLearnHost(null)}/>
     :learnHost==='academy'?<Academy key={acadEntry.run} board={board} level={level} initialTicket={acadEntry.ticket} progress={(progress as LearnProgress&{learn?:{academy?:AcademyProgress}}).learn?.academy}
       onProgress={a=>setProgressRaw(cur=>{const c=cur as LearnProgress&{learn?:{academy?:AcademyProgress}};const n={...c,learn:{...(c.learn??{}),academy:a}} as unknown as Progress;saveProgress(n);return n;})}
       onBoard={(b,m)=>{academyOwn.current=true;try{replace(b,m);}finally{academyOwn.current=false;}}} onShow={id=>{if(!at(board,id))return;select(id);zoomToDevice(id);const el=document.querySelector(`[data-device="${id}"]`);if(el)window.setTimeout(()=>ringElement(el,at(board,id)?.name??'',5000),360);}}
       onCommands={onCommand} onClose={()=>setLearnHost(null)}/>
     :learnHost==='protolab'?<ProtocolLab key={labEntry.run} initialScenario={labEntry.scenario} level={level} onClose={()=>setLearnHost(null)} onDone={id=>learnDone('labs',id)} onTry={(sc,opt)=>{try{replace(labBoard(sc,opt),`Protocol Lab: ${sc} · ${opt} on the map — try it, break a link, watch it recover.`);setLearnHost(null);window.setTimeout(()=>fitRef.current(),160);}catch(e){note(`Could not load that option: ${(e as Error).message}`);}}}/>:null}</div></Presence>
    <Presence show={Boolean(careerOpen&&!chassisOpen)}><div className={`path-host career-host sheet-${sheetSnap}`} style={pathHostStyle}>{sheetHandle}<div className="career-head"><span className="lg-spacer"/><button onClick={()=>setCareerOpen(false)} aria-label="Close career path">×</button></div>
      {/* v33 (B26): a beginner's front door when no level has been started yet */}
      {!(progress as CareerProgress).career?.levels||!Object.values((progress as CareerProgress).career?.levels??{}).some(r=>r?.startedAt)?<div className="career-newbie"><strong>New to networking?</strong><span>Start with the Home network — one router, a switch and a few devices, explained step by step.</span><button className="primary" onClick={()=>startCareerLevel('home' as CareerLevelId)}>Start Home</button></div>:null}<CareerPath board={board} rt={rt} progress={progress as CareerProgress}
      onStartLevel={id=>startCareerLevel(id)}
      onOpen={target=>{const [k,v]=target.split(':');if(k==='procedure'){setCareerOpen(false);startWalk(v);return;}if(k==='exercise'){const ex=findEx(v);if(ex){setCareerOpen(false);startExercise(ex);}}else if(k==='skill'){setCareerOpen(false);setAssistTab('skills' as AssistantTab);setPlannerOpen(true);}else if(k==='drill'){setCareerOpen(false);const lv=CAREER_LEVELS.find(l=>l.id===v);if(lv){const r=startDrill(board,rt,lv);if(r.board!==board)update(r.board,`Failure drill: ${lv.drill?.title??'something broke'} — find it and fix it.`);else note(`Failure drill: ${lv.drill?.title??'started'} — find it and fix it.`);}}else if(k==='quiz')setQuizFor(v as CareerLevelId);}}/></div></Presence>
    {quizFor&&<CareerQuiz title={CAREER_LEVELS.find(l=>l.id===quizFor)?.title??'Level'} questions={quizQs} onClose={()=>setQuizFor(null)} onDone={score=>{const st=levelStatus(board,rt,quizFor);setProgressRaw(cur=>{const n=recordLevel(cur as CareerProgress,st,{quizScore:score}) as Progress;saveProgress(n);return n;});setQuizFor(null);note(`Quiz saved: ${score}/3.`);}}/>}
    {unifiFor&&!chassisOpen&&(()=>{const ud=at(board,unifiFor);return ud?<div className="path-host unifi-host"><div className="career-head"><span className="lg-spacer"/><button onClick={()=>setUnifiFor(null)} aria-label="Close UniFi Network">×</button></div><UnifiController onClearNotices={()=>{note(`UniFi Network controller · ${at(board,unifiFor)?.name??''}`);setTeach(null);}} board={board} device={ud} onChange={nb=>update(nb,`UniFi Network: applied changes for ${ud.name}`)}/></div>:null;})()}
    <Presence show={Boolean(failOpen&&!chassisOpen)}><div className="path-host fail-host"><FailureLab board={board} onChange={(nb,m)=>update(nb,m)} onFocus={id=>{select(id);zoomToDevice(id);}} onClose={()=>setFailOpen(false)}/></div></Presence>
    <Presence show={Boolean(aiOpen&&!chassisOpen)}><div className="path-host"><AiJobPanel board={board} rt={rt as never} onFocus={id=>{select(id);zoomToDevice(id);}} onClose={()=>setAiOpen(false)}/></div></Presence>
    {pathFrom!==null&&!chassisOpen&&<div className="path-host"><PathInspector engine={engine} board={board} rt={rt} fromId={pathFrom||sel?.id} onChange={(nb,m)=>update(nb,m)} onFocus={id=>{select(id);zoomToDevice(id);}} onClose={()=>setPathFrom(null)}/></div>}
    {osiOpen&&!chassisOpen&&<OsiLens board={board} initialFrom={osiOpen.from} initialTo={osiOpen.to} onHighlight={id=>{select(id);zoomToDevice(id);}} onClose={()=>setOsiOpen(null)}/>}
    {exportOpen&&<ExportDialog date={new Date().toISOString().slice(0,10)} board={board} onProject={p=>update({...board,project:p},'Project details saved.')} onClose={()=>setExportOpen(false)}/>}
    {explain&&!chassisOpen&&<ExplainPanel key={explain.kind==='cable'?explain.id:`${explain.e.device}:${explain.e.port}`} board={board} target={explain} onBoard={(nb,msg)=>update(nb,msg)} onClose={()=>setExplain(null)}/>}
     {/* v37 LRN-2: the end-of-level moment is a centred card over the map (its text is not repeated in the status line) */}
     {levelCard&&<div className="level-complete-host" role="presentation" onPointerDown={e=>{if(e.target===e.currentTarget)setLevelCard(null);}}><LevelCompleteCard card={levelCard} onClose={()=>setLevelCard(null)} onStartLevel={id=>{setLevelCard(null);startCareerLevel(id);}}/></div>}
     {/* v37 DC-8: Front / Rear is a segmented control inside the elevation */}
     {view==='dc'&&show2D&&!floorMode&&!chassisOpen&&<div className="dc-side-seg" role="group" aria-label="Rack side">{(['front','rear'] as const).map(sd=><button key={sd} type="button" aria-pressed={dcSide===sd} aria-label={sd==='front'?'Front view':'Rear view'} title={sd==='front'?'Front: data ports and cables':'Rear: PSUs, fans and airflow'} onClick={()=>{if(dcSide===sd)return;setDcSide(sd);note(sd==='rear'?rearViewNote(board):'Front view.');}}>{sd==='front'?'Front':'Rear'}</button>)}</div>}
    {showLegend&&show2D&&!chassisOpen&&!floorMode&&board.cables.length>0&&!legendOpen&&<button type="button" className="legend-pill" aria-label="Show cable color legend" onClick={()=>setLegendOpen(true)}>{cableLegendItems(board,cableMode).slice(0,4).map(it=><i key={it.label} style={{background:it.color}}/>)}<span>Legend</span></button>}
    {showLegend&&legendOpen&&show2D&&!chassisOpen&&!floorMode&&board.cables.length>0&&<div className="cable-legend" role="group" aria-label="Cable color legend">
     <select aria-label="Color cables by" value={cableMode} onChange={e=>setCableMode(e.target.value as CableColorMode)}><option value="type">Cable type</option><option value="vlan">VLAN</option><option value="subnet">Subnet</option><option value="vrf">VRF</option><option value="speed">Speed</option><option value="status">Link status</option></select>
     <p className="legend-lights" aria-label="Link lights">{(['green','amber','red'] as const).map(k=><span key={k}><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="4" className={`end-light ${k}`}/></svg> {LIGHT_LEGEND[k]}</span>)}</p>
     {legendCounts&&<p className="legend-counts" aria-label="Link states">{([['STP BLK',legendCounts.blk,'blk'],['err-disabled',legendCounts.err,'err'],['suspended',legendCounts.susp,'susp'],['admin down',legendCounts.admin,'admin'],['no carrier',legendCounts.nocar,'nocar']] as [string,number,string][]).map(([l,n,k])=><span key={k} className={`lc lc-${k}${n?' on':''}`}><b>{n}</b> {l}</span>)}</p>}
     <ul className="legend-segs" onMouseLeave={()=>segFocus(null)}>{cableLegendItems(board,cableMode).slice(0,16).map(it=><li key={it.label} tabIndex={0} onMouseEnter={()=>segFocus(it.label)} onFocus={()=>segFocus(it.label)} onBlur={()=>segFocus(null)} title={`Highlight ${it.label} on the map`}><svg width="22" height="8" aria-hidden="true"><line x1="1" y1="4" x2="21" y2="4" stroke={it.color} strokeWidth="3.5" strokeDasharray={it.dash} strokeLinecap="round"/></svg>{it.label}</li>)}</ul>
     <div className="role-legend">{[...new Set(board.devices.map(v=>deviceRole(v,board)))].slice(0,10).map(r=>{const s=ROLE_STYLE[r as Role];return <span key={r} title={s.label}><svg width="16" height="16" viewBox="-9 -9 18 18" aria-hidden="true"><circle r="9" fill={s.color}/><g transform="translate(-6.5 -6.5) scale(.54)"><path d={s.icon} fill="none" stroke={s.ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></g></svg>{s.label}</span>;})}</div>
     <button className="legend-x" aria-label="Hide legend" onClick={()=>setLegendOpen(false)}>×</button>
    </div>}
    {view==='dc'&&!chassisOpen&&!focusCard&&!(mountTools&&!ws.inspector.collapsed)&&pick&&at(board,pick)&&(()=>{const dv=at(board,pick)!;return <aside key={`${dcFloor?"floor":three?"3d":"2d"}:${dv.id}`} ref={placeFloat} className="di-float" aria-label="Device identity"><button type="button" className="di-pill-chip" aria-label={`${dv.name}: show the device card`} onClick={e=>{const a=(e.currentTarget as HTMLElement).parentElement;a?.classList.toggle('open');}}><i className="di-dot" aria-hidden="true"/>{dv.name} <span aria-hidden="true">▸</span></button><div className="di-float-body">{devHeader(dv)}
     <div className="di-float-acts">{!noNetCfg(dv)&&<button type="button" className="primary" onClick={()=>openConfig(dv.id,'config')}>Configure</button>}{hasFacilityPanel(dv)&&<button type="button" className="primary" onClick={()=>openConfig(dv.id,'config')}>Facility</button>}{!noNetCfg(dv)&&<button type="button" onClick={()=>openCLI(dv.id)}>CLI</button>}<button type="button" onClick={()=>openConfig(dv.id,'physical')}>Physical</button><button type="button" className="ghost" aria-label="Clear the selection" onClick={()=>setPick('')}>×</button></div></div></aside>;})()}
    {ctx&&ctxItems.length>0&&<ContextMenu x={ctx.x} y={ctx.y} title={ctxTitle} items={ctxItems} onClose={()=>setCtx(null)}/>}
    {settingsOpen&&<DialogShell label="Settings" className="settings-dlg" onClose={()=>{setSettingsOpen(false);setPtAsk(false);}}>
     <h5>Appearance</h5>
     <ThemeSetting/>
     <h5>Sound</h5>
     <UiSoundsToggle/>
     <p className="fine">Off by default. Quiet cues for a seated module, a link coming up and an error — generated in the browser, no audio files.</p>
     <h5>Files</h5>
     <label className="srv-toggle"><input type="checkbox" role="switch" aria-checked={ptOn} checked={ptOn} onChange={e=>{if(!e.target.checked){setPtOn(PT_FILES_SETTING.set(false));note('Packet Tracer file support is off.');return;}if(ptAsk)return;setPtAsk(true);}}/>{PT_FILES_SETTING.label}</label>
     <p className="fine">Off by default. Plain Packet Tracer XML always works; .pkt / .pka need this switch.</p>
     {ptAsk&&<div className="settings-notice" role="alertdialog" aria-label="Packet Tracer file support notice"><p>{PT_FILES_SETTING.notice}</p><div className="lg-actions">
      <button type="button" onClick={()=>{setPtAsk(false);note('Packet Tracer file support stays off.');}}>Decline</button>
      <button type="button" className="primary" onClick={()=>{const c=window.confirm;window.confirm=()=>true; /* the notice was shown and accepted here */let on=false;try{on=PT_FILES_SETTING.set(true);}finally{window.confirm=c;}setPtOn(on);setPtAsk(false);note(on?'Packet Tracer file support is on: File ▸ Import / Export now offer .pkt / .pka.':'Could not turn Packet Tracer file support on (storage unavailable).');}}>Accept and turn on</button></div></div>}
    </DialogShell>}
    {projectsOpen&&<ProjectsDialog board={board} projectId={projectId} projectName={projectName} projectNotes={projectNotes} level={level}
     onOpenBoard={(nb,nm,id,notes)=>{setProjectId(id);setProjectName(nm);setProjectNotes(notes??'');exportedBoard.current=nb;replace(nb,`Opened “${nm}” (${nb.devices.length} devices, ${nb.cables.length} links).`,'open');}}
     onLoadLab={(labId,label)=>{setProjectId(undefined);setProjectName(label);setProjectNotes('');setProjectsOpen(false);ensureNetView(labId);loadLab(labId);}}
     onSaved={(entry,msg)=>{setProjectId(entry.id);setProjectName(entry.name);setProjectNotes(entry.notes??'');exportedBoard.current=board;note(msg);}}
     onRenamed={(nm)=>{setProjectName(nm);}}
     onClose={()=>setProjectsOpen(false)}/>}
    {feedbackOpen&&<FeedbackDialog board={board} context={{workspace:view==='dc'?'datacenter':view,level,selectedDevice:sel?.name,selectedModel:sel?.modelKey,recentActions:notes50.slice(0,5).map(n=>n.text)}} onClose={()=>setFeedbackOpen(false)}/>}
    {complexPdu&&<ComplexPduDialog board={board} init={complexPdu} onClose={()=>setComplexPdu(null)} onCreate={sp=>{setComplexPdu(null);fireSpec(sp,sp.edit);openDock('pdus');}}/>}
    {!chassisOpen&&!floorMode&&wsWrap('tray',<DeviceTray modules={q=><ModuleTray board={board} query={q} armed={heldOptic} tileProps={moduleTileProps} onLearn={()=>onNavigate?.('optics')}/>} allowCats={trayAllowed(ob.tier)} scope={trayScope} labs={LAB_PRESETS.map(l=>({id:l.id,label:l.label,sub:l.sub,run:()=>loadLab(l.id)}))} open={trayOpen} onToggle={()=>setTrayOpen(o=>!o)} kinds={libraryGroups.flatMap(g=>g.kinds)} itemProps={trayItemProps} cableProps={trayCableProps} armedCable={pendingCable?.type} autoArmed={autoCable!==undefined} onAuto={()=>{if(autoCable!==undefined){setAutoCable(undefined);note('Automatic connection off.');}else{setPendingCable(null);setAutoCable(null);note('Automatic connection: click any port, then the far-end port. The compatible cable and optics are picked for you.');}}} view={view} onRack={quickRack} onOpenRack={()=>quickRack('orv3')} onAutoRack={autoRack} racks={board.racks.length}
     right={<><PduList onOpen={()=>openDock('pdus')} pdus={pdus} selected={selPdu} onSelect={id=>{setSelPdu(id);const r=pdus.find(x=>x.id===id);if(r){showEvents(r.events);setHighlight([...new Set(r.events.filter(e=>e.cable&&e.action!=='drop').map(e=>e.cable!))]);}}} onDelete={id=>setPdus(p=>p.filter(x=>x.id!==id))} onClear={()=>{setPdus([]);setSimEvents([]);setSimCursor(-1);setHighlight([]);}}/><ModeSwitch mode={simMode} setMode={switchSim}/></>}/>)}
   </section>

   {mountTools&&wsWrap('inspector',<aside className="builder-dock" id="builder-workflow" aria-label="Build workflow">
    <div className="workflow-top">
     <span className="workflow-kicker">{focusCard?'INSPECTOR':'FORM & RACK TOOLS'}</span><small>{focusCard?(saved?'Saved locally':'Not saved'):'Click blank canvas to tuck away'}</small>
    </div>
    {focusCard?<>{focusCard}</>:<>
    <p className="workflow-sub">Optional form helpers for racks, stacking, cable inspection &amp; path checks — or work directly on the map.</p>
    {pick&&at(board,pick)?(()=>{const dv=at(board,pick)!;return <div className="di-flow" aria-label="Device identity">{devHeader(dv)}<div className="di-float-acts">{hasFacilityPanel(dv)?<button type="button" className="primary" onClick={()=>openConfig(dv.id,'config')}>Facility</button>:!noNetCfg(dv)&&<button type="button" className="primary" onClick={()=>openConfig(dv.id,'config')}>Configure</button>}{!noNetCfg(dv)&&<button type="button" onClick={()=>openCLI(dv.id)}>CLI</button>}<button type="button" onClick={()=>openConfig(dv.id,'physical')}>Physical</button></div></div>;})():null}
    <nav className="workflow-tabs" aria-label="Build steps">{workflow.map(([step,label],i)=><button key={step} aria-current={tool===step?'step':undefined} aria-pressed={tool===step} onClick={()=>setStep(step)}><span>{String(i+1).padStart(2,'0')}</span>{label}</button>)}</nav>
    <section ref={dockScroll} className="builder-form workflow-form" aria-label={`${workflow.find(([k])=>k===tool)?.[1]??'Advanced'} tools`}>
     <>
      {tool==='device'&&<>
       <h2>Add equipment &amp; racks</h2>
       <p className="workflow-copy">Drag gear from the device library {ws.tray.mode==='float'?'window':!desk||ws.tray.edge==='bottom'?'below the map':ws.tray.edge==='left'?'on the left':ws.tray.edge==='right'?'on the right':'above the map'} directly onto the map or a rack U — or use the rack &amp; placement forms below.</p>
       <div className="workflow-row"><button className="primary" onClick={()=>{const el=document.querySelector<HTMLInputElement>('[aria-label="Search equipment"]');el?.focus();el?.select();}}>Search the device tray</button>{board.devices.length>=2&&<button onClick={()=>setStep('cables')}>Go to Connect</button>}<button onClick={()=>{setTools(false);openExercisePanel();}}>Guided exercises →</button></div>
       {view==='network'&&!board.devices.length&&!board.racks.length&&<div className="workflow-hint practice-start"><strong>Hands-on starter lab · Wiring practice</strong><p>Four staged devices: cable three links, configure access &amp; trunk VLANs, then trace end to end (also under Labs ▸ Start wiring practice).</p><div className="workflow-row"><button onClick={()=>{replace(wiringPractice(),'Practice staged: start with the workstation → access switch link.');setNet3d(false);setStep('cables');window.setTimeout(()=>fitRef.current(),0);}}>Start wiring practice</button><button onClick={()=>{setTools(false);setLearnHost('path');}}>Learning path</button></div></div>}
       <details><summary>Add a rack{board.racks.length?` (${board.racks.length})`:''}</summary><label>Rack name<input value={rackName} maxLength={40} onChange={e=>setRackName(e.target.value)}/></label><label>Rack height (U)<input type="number" min="6" max="48" value={height} onChange={e=>setHeight(Number(e.target.value))}/></label><div className="workflow-row"><button onClick={rack}>Add rack</button><button onClick={()=>quickRack('orv3')}>+ Open Rack V3</button><button onClick={()=>addDevice('patch',undefined,'shelf-1u-cantilever')}>+ 1U shelf</button></div></details>
       {board.devices.length>0&&<details className="device-details"><summary>Device details &amp; rack placement{d?` · ${d.name}`:''}</summary>
        <label>Selected device<select aria-label="Selected device" value={pick} onChange={e=>select(e.target.value)}><option value="">Choose device</option>{options(board.devices)}</select></label>
        {d&&<>
         <label>Device name<input key={`${d.id}:${d.name}`} defaultValue={d.name} maxLength={40} onBlur={e=>{const name=e.target.value.trim();if(name&&name!==d.name)patch(d.id,{name},'Device name updated.');else e.target.value=d.name;}}/></label>
         <label>Hardware model<select aria-label="Device hardware model" value={d.reference||d.modelKey||applianceModels[d.kind][0].key} onChange={e=>{const v=e.target.value;if(isReference(v))patch(d.id,{reference:v,modelKey:undefined},'Chassis reference changed. Check the installed cables for fit.');else if(isApplianceModel(d.kind,v))patch(d.id,{reference:undefined,modelKey:v},'Hardware model changed. Check the installed cables for fit.');}}>{applianceModels[d.kind].map(m=><option key={m.key} value={m.key}>{m.brand} · {m.model}</option>)}{d.kind==='switch'&&Object.entries(references).map(([id,r])=><option key={id} value={id}>{r.brand} · {r.model}</option>)}</select></label>
         <div className="workflow-row"><button onClick={()=>showChassis(d.id)}>360° hardware view</button><button onClick={()=>rotateDevice(d.id)}>Turn 45°</button><button onClick={()=>removeById(d.id)} className="danger-btn">Remove device</button></div>
         <label>Rack<select aria-label="Rack" value={placement} onChange={e=>setPlacement(e.target.value)}><option value="">Off-rack (desk / bench)</option>{board.racks.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
         <label>Starting rack unit<input type="number" min="1" max="48" value={unit} onChange={e=>setUnit(e.target.value)}/></label>
         <div className="workflow-row">
          <button onClick={mount}>Apply rack placement</button>
          {placement&&<button onClick={()=>mountTo(d.id,placement)} title="Auto-find best open U (installs a 1U shelf automatically for desktop units)">Auto-mount / shelf</button>}
          {d.rack&&<><button onClick={()=>nudgeRack(d.id,1)} title="Move up to the next open U">▲ Up 1U</button><button onClick={()=>nudgeRack(d.id,-1)} title="Move down to the next open U">▼ Down 1U</button><button onClick={()=>unrack(d.id)} title="Remove from rack back to desk/bench">Unrack</button></>}
          {!board.racks.length&&<button onClick={()=>mountInNewRack(d.id,'eia19')}>+ New rack &amp; mount</button>}
         </div>
        </>}
       </details>}
      </>}

      {tool==='configure'&&<ConfigurePanel board={board} device={d} port={configPort} onDevice={select} onPort={setConfigPort} onPatch={(delta,msg)=>{if(d)patch(d.id,delta,msg);}} note={note} onFocus={openPort} onManage={()=>{if(d)openCLI(d.id);}} onVerify={()=>setStep('test')}/>}

      {tool==='stack'&&<>
       <p className="fine">Stack devices physically on top of each other on the lab bench or flush in a Data Center rack. Stacked switches can also share a rear stack backplane.</p>
       <label>Device to stack<select aria-label="Device to stack" value={pick} onChange={e=>{setPick(e.target.value);setStackTarget('');}}><option value="">Choose device</option>{options(board.devices)}</select></label>
       {d&&<>
        <label>Stack on top of<select aria-label="Stack on top of" value={stackTarget} onChange={e=>setStackTarget(e.target.value)}><option value="">Choose base or stack</option>{options(stackCandidates)}</select></label>
        <div className="fru-row">
         <button className="primary" disabled={!stackTarget} onClick={()=>{
          const target=at(board,stackTarget);if(!target)return;
          const res=view==='dc'&&target.rack?stackAboveInRack(board,d.id,target.id):placeOnStack(board,d.id,target.id);
          update(res.board,res.message);
          const placed=at(res.board,d.id);setPlacement(placed?.rack||'');setUnit(String(placed?.unit||1));setStackTarget('');
         }}>Stack on selected</button>
         <button onClick={()=>addOnTopOf(d.id)}>Create &amp; stack +1 above</button>
        </div>
        {chain.length>1&&<div className="stack-order-card" role="group" aria-label="Current device stack">
         <strong>Stack order (top → bottom)</strong>
         <ol reversed className="stack-list">
          {[...chain].reverse().map((m,revIdx)=>{
           const tierNum=chain.length-revIdx;
           return <li key={m.id} className={m.id===d.id?'active-stack-row':''}>
            <span>Tier {tierNum} · {m.name}{m.rack?` (U${m.unit})`:''}</span>
            {m.id===d.id&&<div>
             <button disabled={tierNum===chain.length} onClick={()=>{const r=reorderInStack(board,d.id,'up');update(r.board,r.message);}}>Move up</button>
             <button disabled={tierNum===1} onClick={()=>{const r=reorderInStack(board,d.id,'down');update(r.board,r.message);}}>Move down</button>
             <button onClick={()=>{const r=unstackDevice(board,d.id);update(r.board,r.message);}}>Unstack</button>
            </div>}
           </li>;
          })}
         </ol>
         {d.kind==='switch'&&d.stackOn&&at(board,d.stackOn)?.kind==='switch'&&<button aria-pressed={Boolean(d.stackBackplane)} onClick={()=>patch(d.id,{stackBackplane:!d.stackBackplane},`${d.name} switch stack backplane ${!d.stackBackplane?'enabled':'disabled'}.`)}>Switch stack backplane: {d.stackBackplane?'Enabled':'Disabled'}</button>}
        </div>}
       </>}
      </>}

      {tool==='cables'&&<WiringPanel board={board} start={wireStart} end={wireEnd} type={cableType} onStart={setWireStart} onEnd={setWireEnd} onType={setPreferredCable} onConnect={wire} onInspect={openLink} onBuild={()=>setStep('device')} onConfigurePort={openPort} onConfigure={()=>{const next=nextPracticeConfig(board);if(next)openPort(next);else setStep('configure');}}/>}
      {tool==='test'&&<>
       <h2>Verify the path</h2>
       <p className="workflow-copy">{traceMode==='l3'?'Traceroute between two devices: every router on the way answers, so a routed fabric (ECMP across spines included) shows the hop where traffic stops.':'Trace a frame between two endpoints. Carrier alone does not prove VLAN forwarding.'}</p>
       <div className="seg" role="group" aria-label="Path check">{([['l3','Layer 3 (traceroute)'],['l2','Layer 2 (frame path)']] as const).map(([k,l])=><button key={k} aria-pressed={traceMode===k} onClick={()=>{setTraceModeRaw(k);setHighlight([]);setHops([]);setTraceMessage('');}}>{l}</button>)}</div>
       <label>Source<select aria-label="Source" value={traceFrom} onChange={e=>{setTraceFrom(e.target.value);setHighlight([]);setHops([]);setTraceMessage('');}}><option value="">Choose source</option>{options(board.devices.filter(x=>x.kind!=='patch'))}</select></label>
       <label>Destination<select aria-label="Destination" value={traceTo} onChange={e=>{setTraceTo(e.target.value);setHighlight([]);setHops([]);setTraceMessage('');}}><option value="">Choose destination</option>{options(board.devices.filter(x=>x.kind!=='patch'&&x.id!==traceFrom||x.id===traceTo))}</select></label>
       <button className="primary" disabled={!traceFrom||!traceTo||traceFrom===traceTo} onClick={trace}>{traceMode==='l3'?'Run traceroute':'Check Layer 2 path'}</button>
       {traceMessage&&<div className="workflow-hint"><strong>Path result</strong><p>{traceMessage}</p></div>}
       <ol className="path-ledger" aria-label="Frame path">{hops.map(h=><li key={h.cable}><strong>{h.ok?'Passed':'Blocked'} · {h.frame}</strong><span>{h.from} → {h.to}</span><small>{h.detail}</small></li>)}</ol>
      </>}
      {tool==='inspect'&&<>
       <h2>Inspect a direct link</h2><p className="workflow-copy">Select a cable on the 2D map or from the list.</p>
       <label>Cable to inspect<select aria-label="Cable to inspect" value={inspected?.id??''} onChange={e=>setChosenCable(e.target.value)}><option value="">Choose a cable</option>{board.cables.map(c=><option key={c.id} value={c.id}>{endpointLabel(board,c.a)} ↔ {endpointLabel(board,c.b)}</option>)}</select></label>
       {inspected&&<div className="inspect-result"><strong>{cableTitle(inspected)} · {carrier(board,inspected)?'Carrier up':'Carrier down'}</strong><small>{linkDetail(board,inspected).reason}</small><CableOrder board={board} cable={inspected} onBoard={(nb,m)=>update(nb,m)}/>{[inspected.a,inspected.b].map(e=>{const x=at(board,e.device)!,p=portProfile(x,e.port);return <div key={e.device}><span>{endpointLabel(board,e)}</span><small>{endpointConnectorText(x,e.port)} · {x.kind==='patch'?'Passive patch':!deviceOnline(x)?'Powered off / no PSU':x.disabled.includes(e.port)?'Administratively down':'Enabled'}{x.kind==='switch'?' · '+(p.mode==='access'?'Access VLAN '+p.vlan:'Trunk allows '+p.allowed.join(', ')):''}</small><button onClick={()=>openPort(e)}>Configure {x.name} port</button></div>;})}<button className="danger-btn" onClick={()=>{update({...board,cables:board.cables.filter(c=>c.id!==inspected.id)},'Disconnected the selected cable. Both ports are now free.');setChosenCable('');}}>Disconnect link</button></div>}
      </>}
      {tool==='guide'&&<div className="guide-notes">
       <h2>Lab guide</h2><div className="coach-inline" role="note"><strong>{coach.title}:</strong> {coach.body}</div>
       <article><strong>Patch the actual endpoints</strong><p className="fine">Cu/Fo labels are simulator slots. Select or inspect a port to see its physical label. Some visible chassis ports are inspection-only. This lab does not certify OEM module or cable compatibility.</p></article>
       <article><strong>Wired is not configured</strong><p className="fine">Check port admin state, then access VLANs on endpoint links and allowed VLANs on switch trunks. Verify from source to destination to inspect the actual frame path.</p></article>
       <article><strong>Physical vs. logical stacking</strong><p className="fine">Setting one device on another is physical only — it shares rack space, not a control plane. A switch stack is logical: the stack cables (backplane) join the members into one switch with one configuration, and frames cross the backplane instead of front-panel links. Turn the backplane on for each member to form the stack.</p></article>
       <article><strong>Inspect in 3D</strong><p className="fine">Double-click a device on the map or bench for full orbit. 3D and rack views use the same equipment, cables and port states.</p></article>
      </div>}
     </>
     <details className="workflow-more" open><summary>More tools</summary>
      <div className="workflow-row">{([['stack','Stack devices'],['inspect','Cable inspector'],['guide','Lab guide']] as const).map(([step,label])=><button key={step} onClick={()=>setStep(step)} aria-pressed={tool===step}>{label}</button>)}</div>
      <label className="workflow-check"><input type="checkbox" checked={quickTools} onChange={e=>{setQuickTools(e.target.checked);if(!e.target.checked)dismissHoverNow();}}/> Enable device hover shortcuts</label>
      <details><summary>Sample, save and import</summary>
       <div className="lab-presets">{LAB_PRESETS.map(l=><button key={l.id} onClick={()=>loadLab(l.id)} title={l.sub}>Load {l.label}</button>)}</div>
       <button disabled={board.devices.length>0||board.racks.length>0} onClick={()=>loadSample(starter(),'Sample loaded. The laptop and rack server share a switch.')}>Load sample into empty workspace</button>
       <button disabled={board.devices.length>0||board.racks.length>0} onClick={()=>loadSample(trunkStarter(),'Loaded a two-switch trunk lab with a fault. Check the path from the workstation to the server.')}>Load VLAN trunk challenge</button>
       <button disabled={board.devices.length>0||board.racks.length>0} onClick={()=>loadSample(opticsStarter(),'Loaded two racked switches with an optical mismatch and unseated PSU. Inspect in 3D or Path check.')}>Load optics &amp; PSU lab</button>
       <button disabled={board.devices.length>0||board.racks.length>0} onClick={()=>loadSample(stackStarter(),'Loaded a 3-switch stack and 2-server stack across Network Builder and Data Center.')}>Load stacked lab &amp; rack</button>
       {(board.devices.length>0||board.racks.length>0)&&<button className="danger-btn" onClick={()=>replace(blank(),'Cleared workspace. Ctrl+Z (or File ▸ Restore previous workspace) brings it back.','new')}>Clear workspace</button>}
       <button onClick={exportBoard}>Download layout</button>
       <label>Open layout JSON<input type="file" accept=".json,application/json" onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;const n=++ticket.current;setFile(null);try{if(f.size>6_000_000)throw new Error('Layout is larger than 6 MB.');const next=parseProjectFile(await f.text(),f.name).board; /* reads what Download layout saves, and a plain layout */if(n!==ticket.current)return;setFile(next);setFileMessage(`${next.devices.length} devices, ${next.racks.length} racks. Apply to replace this local workspace.`);}catch(err){if(n===ticket.current)setFileMessage(err instanceof Error?err.message:'Unable to read layout.');}}}/></label>
       <p className="fine" aria-live="polite">{fileMessage}</p>
       {file&&<button onClick={()=>replace(file,'Imported layout. No data was sent from the browser.','open')}>Apply imported layout</button>}
      </details>
     </details>
    </section>
    </>}
   </aside>)}
   {/* v34: bottom dock — below the map, never over its centre. v77: across the whole window, under the device tray and the Configure panel too */}
   {dockOpen&&!chassisOpen&&!(view==='dc'&&dcFloor)&&<BottomDock consoleLabel={cliBottom?'CLI':'Console'} startMin={dockMin0.current} stow={dockStow} onMode={m=>{dockMin0.current=false;setDockMode(m);}} slim={slimCli} linked={(()=>{const l=linkFor('console');const d=l?at(board,l.device):undefined;return l&&d?<span className="bd-link">{cliBottom?'CLI on':'Console on'}<LinkChip link={l} name={d.name} onShow={zoomToDevice}/></span>:undefined;})()} tab={dockTab} setTab={t=>{setDockTab(t);if(t==='events')setEvUnread(0);if(t==='check'&&!board.activity){setActivityView(false);setActivityAuthor(false);}}} onClose={()=>setDockOpen(false)} height={dockH} setHeight={setDockH} escIdle={()=>escIdle.current()} restore={dockRestore} minimize={dockMinimize}
    badges={{events:dockTab==='events'?0:evUnread,sim:simEvents.length||0,pdus:pdus.length||0,check:checkRows.length?`${checkRows.filter(r=>r.ok).length}/${checkRows.length}`:''}}>{{
    events:<EventLog events={netEvents} names={id=>at(board,id)?.name??id} portName={(id,pt)=>{const dv=at(board,id);try{return dv&&ports(dv).includes(pt)?portDisplayName(dv,pt,'short'):pt;}catch{return pt;}}} onFocus={(id,port)=>{const dv=at(board,id);if(!dv)return;select(id);zoomToDevice(id);const norm=(x:string)=>x.toLowerCase().replace(/\s+/g,''),pid=port?ports(dv).find(q=>q===port||norm(realPortName(dv,q))===norm(port)||norm(portDisplayName(dv,q,'short'))===norm(port)||norm(portDisplayName(dv,q,'long'))===norm(port)):undefined;
     const el=(pid&&document.querySelector(`[data-port="${id}:${pid}"]`))||document.querySelector(`[data-device="${id}"]`);if(el)window.setTimeout(()=>ringElement(el,`${dv.name}${port?` ${realPortName(dv,port)}`:''}`,5000),360);}} onClear={()=>{setNetEvents([]);setEvUnread(0);}} onExplain={(e,el)=>requestExplain(e.message??e.text,e.device,el)}/>,
    sim:<SimPanel events={simEvents} names={id=>at(board,id)?.name??id} onHellos={captureHellos} roleOf={id=>{const d=at(board,id);return !d?'other':d.kind==='switch'?'switch':d.kind==='router'?'router':d.kind==='firewall'?'firewall':isHost(d)?'host':'other';}} cursor={simCursor} setCursor={setSimCursor} playing={simPlaying} setPlaying={setSimPlaying} onClose={()=>switchSim('realtime')} onReset={()=>setHighlight([])}/>,
    pdus:<PduTable pdus={pdus} scenarios={scenarios} scenario={scenario} setScenario={switchScenario} onNewScenario={()=>{const id='s'+Date.now().toString(36);setScenarios(v=>[...v,{id,name:`Scenario ${v.length}`}]);switchScenario(id);}}
     onDeleteScenario={()=>{if(scenarios.length<2)return;const rest=scenarios.filter(x=>x.id!==scenario);for(const p of pdus)deletePdu(p.id);scenarioPdus.current.delete(scenario);setScenarios(rest);setScenario(rest[0].id);setPdus(scenarioPdus.current.get(rest[0].id)??[]);}}
     onFire={fireAgain} onEdit={id=>{const p=pdus.find(x=>x.id===id) as (PduRecord&{spec?:ComplexSpec})|undefined;if(p)setComplexPdu({...(p.spec??{proto:p.kind==='TRACE'||p.kind==='DHCP'?'ICMP':p.kind,src:p.src,dst:at(board,p.dst)?.name??p.dst,ttl:32,size:32}),edit:id});}}
     onDelete={deletePdu} onClear={()=>{for(const p of pdus)deletePdu(p.id);setSimEvents([]);setSimCursor(-1);setHighlight([]);}} onComplex={()=>setComplexPdu({})} selected={selPdu}
     onSelect={id=>{setSelPdu(id);const r=pdus.find(x=>x.id===id);if(r){showEvents(r.events);setHighlight([...new Set(r.events.filter(e=>e.cable&&e.action!=='drop').map(e=>e.cable!))]);}}}/>,
    tools:<div className="dock-tools">
     <div className="dock-tools-pick" role="group" aria-label="Instruments">{INSTRUMENTS.map(t=><button key={t.id} type="button" aria-pressed={instr?.id===t.id} onClick={()=>openInstrument(t.id,instr?.cableId??(chosenCable||undefined),instr?.endpoint)}>{t.title}{t.media!=='any'&&<small>{t.media}</small>}</button>)}</div>
     {(()=>{const t=INSTRUMENTS.find(x=>x.id===instr?.id);if(!t||!instr)return <p className="fine">Pick an instrument — or right-click a cable or port → Test with. Results are simulated from the board's cables and optics.</p>;const C=t.Component;
      return <C key={`${t.id}:${instr.n}`} board={board} cableId={instr.cableId} endpoint={instr.endpoint} onBoard={(nb,m)=>update(nb,m)} onClose={()=>setInstr(null)}/>;})()}
    </div>,
    console:cliBottom?cliPane:<DockConsole key={boardGen} board={board} deviceId={(()=>{const id=focus?('id' in focus?focus.id:focus.device):pick;const d=id?at(board,id):undefined;return d&&!isHost(d)&&d.kind!=='patch'?d.id:undefined;})()} rt={rt} names={id=>at(board,id)?.name??id} onBoard={(b,m)=>update(b,m)}/>,
    check:board.activity||activityAuthor||activityView?<ActivityPanel board={board} activity={board.activity} author={activityAuthor} onActivity={a=>{pendingActivity.current=a??null;update({...board,activity:a},a?`Activity: ${a.title}.`:'Activity removed from this board.');}} onBoard={(b,m)=>{/* the panel sets the activity then resets the board to its initial network in one gesture: keep the activity just set */const a=pendingActivity.current!==undefined?pendingActivity.current??undefined:board.activity;pendingActivity.current=undefined;replace({...b,activity:b.activity??a},m,'activity');setActivityAuthor(false);}}/>:<CheckResults rows={checkRows} onFocus={id=>{if(at(board,id)){select(id);zoomToDevice(id);}}}/>}}</BottomDock>}
  </div>
 </main>;
}

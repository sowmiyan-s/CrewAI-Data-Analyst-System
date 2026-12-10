/**
 * Crewlyze — Web App JavaScript
 * Connects to the FastAPI backend at the same origin.
 *
 * Features:
 *  - Multi-project sidebar with create / delete / switch
 *  - LLM provider + model picker with test-connection
 *  - Smart task-card selection with dependency enforcement
 *  - CSV upload + drag-and-drop
 *  - SSE-based live log streaming
 *  - Collapsible data preview table
 *  - Interactive Plotly chart rendering from JSON
 *  - AI Copilot chat with /column slash-command picker
 *  - PDF & CSV download
 *  - Toast notifications
 */

'use strict';

const DEFAULT_THUMBNAIL_SVG = '/assets/placeholder_thumbnail.png';

// ────────────────────────────────────────────────────────────────────────────
// Model catalogue (mirrors the sidebar in the old Streamlit app)
// ────────────────────────────────────────────────────────────────────────────
const MODEL_OPTIONS = {
  nvidia:      [
    'nvidia_nim/meta/llama-3.1-70b-instruct',
    'nvidia_nim/meta/llama-3.1-405b-instruct',
    'nvidia_nim/meta/llama-3.2-1b-instruct',
    'nvidia_nim/meta/llama-3.2-3b-instruct',
    'nvidia_nim/nvidia/llama-3.1-nemotron-70b-instruct',
    'nvidia_nim/nvidia/llama-3.1-nemotron-51b-instruct',
    'nvidia_nim/nvidia/mistral-nemo-minitron-8b-8k-instruct',
    'nvidia_nim/nvidia/nemotron-4-340b-instruct',
    'nvidia_nim/nvidia/nemotron-mini-4b-instruct',
    'nvidia_nim/mistralai/mistral-large-2407',
    'nvidia_nim/mistralai/mistral-7b-instruct-v0.3',
    'nvidia_nim/mistralai/mixtral-8x7b-instruct-v01',
    'nvidia_nim/mistralai/mixtral-8x22b-instruct-v01',
    'nvidia_nim/google/gemma-2-9b-it',
    'nvidia_nim/google/gemma-2-27b-it',
    'nvidia_nim/microsoft/phi-3-mini-128k-instruct',
    'nvidia_nim/microsoft/phi-3-medium-128k-instruct',
    'nvidia_nim/microsoft/phi-3-small-128k-instruct',
    'nvidia_nim/qwen/qwen2-7b-instruct',
    'nvidia_nim/databricks/dbrx-instruct',
    'nvidia_nim/01-ai/yi-large',
    'nvidia_nim/aisingapore/sea-lion-7b-instruct',
    'nvidia_nim/ibm/granite-34b-code-instruct',
    'nvidia_nim/upstage/solar-10.7b-instruct',
    'nvidia_nim/snowflake/arctic-instruct',
    'nvidia_nim/writer/palmyra-med-70b-32k',
    'nvidia_nim/writer/palmyra-fin-70b-32k',
  ],
  minimax:     ['minimaxai/minimax-m3'],
  groq:        ['groq/llama-3.3-70b-versatile','groq/llama-3.1-8b-instant','groq/mixtral-8x7b-32768','groq/gemma2-9b-it'],
  openai:      ['gpt-4o-mini','gpt-4o','gpt-4-turbo','gpt-3.5-turbo'],
  anthropic:   ['claude-3-5-sonnet-20241022','claude-3-opus-20240229','claude-3-sonnet-20240229','claude-3-haiku-20240307'],
  gemini:      ['gemini/gemini-1.5-flash','gemini/gemini-1.5-pro','gemini/gemini-2.0-flash'],
  mistral:     ['mistral/mistral-small-latest','mistral/mistral-large-latest','mistral/open-mixtral-8x7b'],
  huggingface: ['huggingface/HuggingFaceH4/zephyr-7b-beta','huggingface/meta-llama/Llama-2-7b-chat-hf'],
  ollama:      ['ollama/llama3','ollama/mistral','ollama/gemma2'],
  custom:      ['gpt-3.5-turbo', 'gpt-4'],
  cohere:      ['cohere/command-r-plus', 'cohere/command-r', 'cohere/command-light'],
  together:    ['together_ai/meta-llama/Llama-3-70b-chat-hf', 'together_ai/meta-llama/Llama-3-8b-chat-hf', 'together_ai/mistralai/Mixtral-8x7B-Instruct-v0.1'],
  openrouter:  ['openrouter/google/gemma-2-9b-it', 'openrouter/meta-llama/llama-3-8b-instruct', 'openrouter/anthropic/claude-3.5-sonnet'],
  deepseek:    ['deepseek/deepseek-chat', 'deepseek/deepseek-coder'],
  perplexity:  ['perplexity/llama-3-sonar-large-32k-chat', 'perplexity/llama-3-sonar-small-32k-chat'],
};

// ────────────────────────────────────────────────────────────────────────────
// App state
// ────────────────────────────────────────────────────────────────────────────
const state = {
  projects:         [],   // array of project metadata from API
  activeProject:    null, // currently viewed project
  uploadedFile:     null, // File object pending analysis
  uploadedSession:  null, // session_id returned after upload
  results:          null, // latest results JSON
  columns:          [],   // column names from last preview
  colTypes:         {},   // column → dtype string
  chatHistory:      [],   // [{role, content, plot_url}]
  previewMinimized: false,
  sseSource:        null, // current EventSource
  resultsCache:     {},   // session_id -> results JSON cache
  smtpAccounts:     [],   // cache list of SMTP accounts
};

// ────────────────────────────────────────────────────────────────────────────
// DOM refs
// ────────────────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

const els = {
  sidebar:           $('sidebar'),
  sidebarToggle:     $('sidebarToggle'),
  mobileSidebarBtn:  $('mobileSidebarBtn'),
  projectsList:      $('projectsList'),
  newProjectBtn:     $('newProjectBtn'),
  sidebarLogo:       $('sidebarLogo'),
  newProjectWizard:  $('newProjectWizard'),
  wizardStep0:       $('wizardStep0'),
  startWizardCard:   $('startWizardCard'),
  wizardStep1:       $('modalStep1'),
  wizardBack1Btn:    $('wizardBack1Btn'),
  wizardStep2:       $('modalStep2'),
  wizardProjectName: $('wizardProjectName'),
  wizardNextBtn:     $('wizardNextBtn'),
  wizardBackBtn:     $('wizardBackBtn'),
  wizardUploadTitle: $('wizardUploadTitle'),
  dashboardProjectsGrid:  $('dashboardProjectsGrid'),
  dashboardProjectsCount: $('dashboardProjectsCount'),

  // Settings Modal elements
  sidebarSettingsBtn:       $('sidebarSettingsBtn'),
  settingsModal:            $('settingsModal'),
  closeSettingsModal:       $('closeSettingsModal'),
  cancelSettingsBtn:        $('cancelSettingsBtn'),
  saveSettingsBtn:          $('saveSettingsBtn'),
  settingsCooldown:         $('settingsCooldown'),
  settingsCooldownVal:      $('settingsCooldownVal'),
  settingsTestConnectionBtn: $('settingsTestConnectionBtn'),
  settingsConnectionStatus:  $('settingsConnectionStatus'),
  keyNvidia:                $('keyNvidia'),
  keyGroq:                  $('keyGroq'),
  keyOpenai:                $('keyOpenai'),
  keyAnthropic:             $('keyAnthropic'),
  keyGemini:                $('keyGemini'),
  keyMistral:               $('keyMistral'),
  keyHuggingface:           $('keyHuggingface'),
  urlOllama:                $('urlOllama'),
  urlCustom:                $('urlCustom'),
  keyCustom:                $('keyCustom'),
  showCustom:               $('showCustom'),
  keyCohere:                $('keyCohere'),
  keyTogether:              $('keyTogether'),
  keyOpenrouter:            $('keyOpenrouter'),
  keyDeepseek:              $('keyDeepseek'),
  keyPerplexity:            $('keyPerplexity'),

  // Checkboxes
  showNvidia:               $('showNvidia'),
  showGroq:                 $('showGroq'),
  showOpenai:               $('showOpenai'),
  showAnthropic:            $('showAnthropic'),
  showGemini:               $('showGemini'),
  showMistral:              $('showMistral'),
  showHuggingface:          $('showHuggingface'),
  showOllama:               $('showOllama'),
  showCohere:               $('showCohere'),
  showTogether:             $('showTogether'),
  showOpenrouter:           $('showOpenrouter'),
  showDeepseek:             $('showDeepseek'),
  showPerplexity:           $('showPerplexity'),

  llmProvider:       $('llmProvider'),
  llmModel:          $('llmModel'),
  apiKey:            $('apiKey'),
  toggleKey:         $('toggleKey'),
  keyLabel:          $('keyLabel'),
  cooldown:          $('cooldown'),
  cooldownVal:       $('cooldownVal'),
  testConnectionBtn: $('testConnectionBtn'),
  connectionStatus:  $('connectionStatus'),

  statusPill:        $('statusPill'),
  breadcrumb:        $('breadcrumb'),

  // Screens
  landingScreen:     $('landingScreen'),
  runningScreen:     $('runningScreen'),
  resultsScreen:     $('resultsScreen'),

  // Upload
  uploadZone:        $('uploadZone'),
  fileInput:         $('fileInput'),
  uploadedFileMeta:  $('uploadedFileMeta'),
  uploadedFileActions: $('uploadedFileActions'),
  startAnalysisBtn:  $('startAnalysisBtn'),

  // Config modal
  configModal:       $('configModal'),
  closeConfigModal:  $('closeConfigModal'),
  cancelConfigBtn:   $('cancelConfigBtn'),
  runAnalysisBtn:    $('runAnalysisBtn'),
  reportTitle:       $('reportTitle'),

  // Task cards
  taskCleaning:      $('taskCleaning'),
  taskRelations:     $('taskRelations'),
  taskInsights:      $('taskInsights'),
  taskViz:           $('taskViz'),
  taskPredictive:    $('taskPredictive'),
  taskAnomaly:       $('taskAnomaly'),
  taskTrend:         $('taskTrend'),
  taskCardCleaning:  $('taskCardCleaning'),
  taskCardRelations: $('taskCardRelations'),
  taskCardInsights:  $('taskCardInsights'),
  taskCardViz:       $('taskCardViz'),
  taskCardPredictive:$('taskCardPredictive'),
  taskCardAnomaly:   $('taskCardAnomaly'),
  taskCardTrend:     $('taskCardTrend'),

  // Running
  runningTitle:      $('runningTitle'),
  logOutput:         $('logOutput'),
  clearLogBtn:       $('clearLogBtn'),

  // Results
  statsRow:          $('statsRow'),
  tabBtns:           $$('.tab-btn'),
  tabPanels:         $$('.tab-panel'),

  // Preview
  previewTable:      $('previewTable'),
  togglePreviewBtn:  $('togglePreviewBtn'),
  previewTableWrap:  $('previewTableWrap'),

  // Panels
  cleaningContent:   $('cleaningContent'),
  relationsContent:  $('relationsContent'),
  insightsContent:   $('insightsContent'),
  plotlyChartsWrap:  $('plotlyChartsWrap'),
  pngChartsWrap:     $('pngChartsWrap'),
  pngCharts:         $('pngCharts'),
  vizCodeBlock:      $('vizCodeBlock'),
  vizCodeDetails:    $('vizCodeDetails'),

  // Chat
  chatMessages:          $('chatMessages'),
  chatBackBtn:           $('chatBackBtn'),
  chatInput:             $('chatInput'),
  sendChatBtn:           $('sendChatBtn'),
  clearChatBtn:          $('clearChatBtn'),
  colPickerDropdown:     $('colPickerDropdown'),
  toggleExportModeBtn:   $('toggleExportModeBtn'),
  exportChatMarkdownBtn:   $('exportChatMarkdownBtn'),
  exportChatPdfBtn:        $('exportChatPdfBtn'),
  toggleArtifactCanvasBtn: $('toggleArtifactCanvasBtn'),
  chatArtifactCanvas:      $('chatArtifactCanvas'),
  artifactCanvasBody:      $('artifactCanvasBody'),
  closeArtifactCanvasBtn:  $('closeArtifactCanvasBtn'),

  // Export
  exportPdfBtn:      $('exportPdfBtn'),
  downloadCsvBtn:    $('downloadCsvBtn'),
  reRunBtn:          $('reRunBtn'),

  // Sidebar Export
  sidebarProjectActions: $('sidebarProjectActions'),
  sidebarExportPdfBtn:   $('sidebarExportPdfBtn'),
  sidebarExportPptxBtn:  $('sidebarExportPptxBtn'),
  sidebarExportZipBtn:   $('sidebarExportZipBtn'),
  sidebarDownloadCsvBtn: $('sidebarDownloadCsvBtn'),
  sidebarReRunBtn:       $('sidebarReRunBtn'),
  sidebarShareSlackBtn:   $('sidebarShareSlackBtn'),
  sidebarShareDiscordBtn: $('sidebarShareDiscordBtn'),
  sidebarEmailReportBtn:   $('sidebarEmailReportBtn'),

  toastContainer:    $('toastContainer'),

  // User Guide Modal
  sidebarGuideBtn:     $('sidebarGuideBtn'),
  guideModal:          $('guideModal'),
  closeGuideModal:     $('closeGuideModal'),
  closeGuideBtn:       $('closeGuideBtn'),
  docsSearchInput:     $('docsSearchInput'),

  // API Warning Modal
  apiWarningModal:     $('apiWarningModal'),
  warningProviderName: $('warningProviderName'),
  guideToApiBtn:       $('guideToApiBtn'),
  closeApiWarningBtn:  $('closeApiWarningBtn'),

  // Custom dialog modal elements
  customDialogModal:           $('customDialogModal'),
  customDialogTitle:           $('customDialogTitle'),
  customDialogMessage:         $('customDialogMessage'),
  customDialogPromptContainer: $('customDialogPromptContainer'),
  customDialogInput:           $('customDialogInput'),
  customDialogCancelBtn:       $('customDialogCancelBtn'),
  customDialogConfirmBtn:      $('customDialogConfirmBtn'),
  closeCustomDialogBtn:        $('closeCustomDialogBtn'),
  stagePovPanel:               $('stagePovPanel'),
  wizardReportTitle:           $('wizardReportTitle'),
  wizardProjectGoal:           $('wizardProjectGoal'),
  importProjectCard:           $('importProjectCard'),
  importZipFileInput:          $('importZipFileInput'),
  exportZipBtn:                $('exportZipBtn'),
  btnSectionChat:              $('btnSectionChat'),
  btnSectionAgentic:           $('btnSectionAgentic'),
  areaChat:                    $('areaChat'),
  areaAgentic:                 $('areaAgentic'),
  areaHub:                     $('areaHub'),
  btnEnterChat:                $('btnEnterChat'),
  btnEnterAgentic:             $('btnEnterAgentic'),
  btnRenameColQuick:           $('btnRenameColQuick'),
  btnDeleteColQuick:           $('btnDeleteColQuick'),
  chatPreviewDims:             $('chatPreviewDims'),
  relationModal:               $('relationModal'),
  relationModalXSelect:        $('relationModalXSelect'),
  relationModalYSelect:        $('relationModalYSelect'),
  relationModalTypeSelect:     $('relationModalTypeSelect'),
  relationModalDetails:        $('relationModalDetails'),
  relationModalConfirmBtn:     $('relationModalConfirmBtn'),
  relationModalCancelBtn:      $('relationModalCancelBtn'),
  closeRelationModalBtn:       $('closeRelationModalBtn'),
  agenticPlaceholder:          $('agenticPlaceholder'),
  agenticTabsBar:              $('agenticTabsBar'),
  agenticTabPanels:            $('agenticTabPanels'),
  btnRunAgenticPipeline:       $('btnRunAgenticPipeline'),
  sidebarMetricsBtn:           $('sidebarMetricsBtn'),
  metricsScreen:               $('metricsScreen'),
  backToDashboardBtn:          $('backToDashboardBtn'),
  metricsTableBody:            $('metricsTableBody'),
};

// ────────────────────────────────────────────────────────────────────────────
// Screen management
// ────────────────────────────────────────────────────────────────────────────
function showScreen(name) {
  const targetId = (name === 'home' || name === 'landing') ? 'landingScreen' : name + 'Screen';
  ['landingScreen','runningScreen','resultsScreen','metricsScreen'].forEach(id => {
    const el = $(id);
    if (el) el.classList.toggle('active', id === targetId);
  });
  if (name !== 'results' && name !== 'metrics') {
    if (els.sidebarProjectActions) els.sidebarProjectActions.classList.add('hidden');
  } else if (name === 'results') {
    updateSidebarProjectActionsVisibility();
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Status pill
// ────────────────────────────────────────────────────────────────────────────
function setStatus(label, cls) {
  els.statusPill.textContent = label;
  els.statusPill.className = `status-pill ${cls}`;
}

// ────────────────────────────────────────────────────────────────────────────
// Toast notifications
// ────────────────────────────────────────────────────────────────────────────
function toast(msg, type = 'info', durationMs = 2000) {
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  els.toastContainer.appendChild(t);
  setTimeout(() => {
    t.classList.add('hide');
    setTimeout(() => t.remove(), 250);
  }, durationMs);
}

// ────────────────────────────────────────────────────────────────────────────
// Custom Dialog (Alert / Confirm / Prompt)
// ────────────────────────────────────────────────────────────────────────────
function showCustomDialog({ title, message, type = 'confirm', placeholder = '', defaultValue = '' }) {
  return new Promise((resolve) => {
    const modal = els.customDialogModal;
    const titleEl = els.customDialogTitle;
    const messageEl = els.customDialogMessage;
    const promptContainer = els.customDialogPromptContainer;
    const inputEl = els.customDialogInput;
    const cancelBtn = els.customDialogCancelBtn;
    const confirmBtn = els.customDialogConfirmBtn;
    const closeBtn = els.closeCustomDialogBtn;

    titleEl.textContent = title || (type === 'confirm' ? 'Confirm' : type === 'prompt' ? 'Input Required' : 'Alert');
    messageEl.textContent = message || '';

    if (type === 'prompt') {
      promptContainer.classList.remove('hidden');
      inputEl.value = defaultValue;
      inputEl.placeholder = placeholder;
    } else {
      promptContainer.classList.add('hidden');
    }

    if (type === 'alert') {
      cancelBtn.classList.add('hidden');
      confirmBtn.textContent = 'OK';
    } else {
      cancelBtn.classList.remove('hidden');
      confirmBtn.textContent = type === 'confirm' ? 'Confirm' : 'Submit';
    }

    modal.classList.remove('hidden');
    if (type === 'prompt') {
      setTimeout(() => inputEl.focus(), 50);
    }

    function cleanup() {
      modal.classList.add('hidden');
      confirmBtn.removeEventListener('click', onConfirm);
      cancelBtn.removeEventListener('click', onCancel);
      closeBtn.removeEventListener('click', onCancel);
      inputEl.removeEventListener('keydown', onKeyDown);
      modal.removeEventListener('click', onBackdropClick);
    }

    function onConfirm() {
      const val = type === 'prompt' ? inputEl.value : true;
      cleanup();
      resolve(val);
    }

    function onCancel() {
      cleanup();
      resolve(type === 'prompt' ? null : false);
    }

    function onKeyDown(e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    }

    function onBackdropClick(e) {
      if (e.target === modal) {
        onCancel();
      }
    }

    confirmBtn.addEventListener('click', onConfirm);
    cancelBtn.addEventListener('click', onCancel);
    closeBtn.addEventListener('click', onCancel);
    inputEl.addEventListener('keydown', onKeyDown);
    modal.addEventListener('click', onBackdropClick);
  });
}

function customConfirm(message, title = 'Confirm') {
  return showCustomDialog({ title, message, type: 'confirm' });
}

function customPrompt(message, defaultValue = '', placeholder = '', title = 'Input Required') {
  return showCustomDialog({ title, message, type: 'prompt', defaultValue, placeholder });
}

function customAlert(message, title = 'Alert') {
  return showCustomDialog({ title, message, type: 'alert' });
}

// ────────────────────────────────────────────────────────────────────────────
// Fetch Ollama Models
// ────────────────────────────────────────────────────────────────────────────
async function fetchOllamaModels() {
  try {
    const customUrl = localStorage.getItem('api_url_ollama') || 'http://localhost:11434';
    const res = await fetch(`/api/ollama-models?base_url=${encodeURIComponent(customUrl)}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.models && data.models.length > 0) {
        // Prepend 'ollama/' prefix to models if not already present
        const processedModels = data.models.map(m => {
          if (!m.startsWith('ollama/')) {
            return `ollama/${m}`;
          }
          return m;
        });
        MODEL_OPTIONS.ollama = processedModels;
        return processedModels;
      }
    }
  } catch (e) {
    console.error('Failed to fetch Ollama models:', e);
  }
  return MODEL_OPTIONS.ollama; // fallback
}

// ────────────────────────────────────────────────────────────────────────────
// LLM settings persistence & Settings Modal logic
// ────────────────────────────────────────────────────────────────────────────
const DEFAULT_PROVIDERS = [
  'openai', 'anthropic', 'gemini', 'groq', 'nvidia', 'mistral',
  'cohere', 'deepseek', 'together', 'openrouter', 'perplexity', 'ollama', 'custom'
];
let ALL_PROVIDERS = [...DEFAULT_PROVIDERS];
let litellmProvidersList = [];

function getSavedKey(provider) {
  if (provider === 'ollama') return localStorage.getItem('api_url_ollama') || 'http://localhost:11434';
  if (provider === 'custom') {
    const url = localStorage.getItem('api_url_custom') || 'https://api.openai.com/v1';
    const key = localStorage.getItem('api_key_custom') || '';
    return key ? `${url}|${key}` : url;
  }
  return localStorage.getItem(`api_key_${provider}`) || '';
}

function syncActiveApiKey() {
  const provider = els.llmProvider.value;
  const key = getSavedKey(provider);
  els.apiKey.value = key;
  
  const statusEl = document.getElementById('sidebarApiKeyStatus');
  if (statusEl) {
    if (provider === 'ollama' || provider === 'custom') {
      const url = getSavedKey(provider);
      statusEl.innerHTML = `<i data-lucide="link" style="width: 14px; height: 14px; color: var(--cyan);"></i> <span style="color: var(--cyan); text-overflow: ellipsis; overflow: hidden; white-space: nowrap; max-width: 160px;">${url}</span>`;
    } else if (key) {
      statusEl.innerHTML = `<i data-lucide="check-circle" style="width: 14px; height: 14px; color: var(--emerald);"></i> <span style="color: var(--emerald);">API Key Set</span>`;
    } else {
      statusEl.innerHTML = `<i data-lucide="alert-circle" style="width: 14px; height: 14px; color: var(--amber);"></i> <span style="color: var(--amber);">API Key Not Set</span>`;
    }
    if (window.lucide) {
      lucide.createIcons({ attrs: { class: 'icon-svg' } });
    }
  }
}

function saveLlmSettings() {
  localStorage.setItem('llm_provider', els.llmProvider.value);
  localStorage.setItem('llm_model', els.llmModel.value);
}

function populateProvidersDropdown() {
  const currentVal = els.llmProvider.value || localStorage.getItem('llm_provider');
  els.llmProvider.innerHTML = '';
  let selectedExists = false;
  
  ALL_PROVIDERS.forEach(p => {
    const isShown = localStorage.getItem(`show_provider_${p}`) !== 'false';
    if (isShown) {
      const opt = document.createElement('option');
      opt.value = p; opt.textContent = p.toUpperCase();
      els.llmProvider.appendChild(opt);
      if (p === currentVal) selectedExists = true;
    }
  });

  if (selectedExists) els.llmProvider.value = currentVal;
  else if (els.llmProvider.options.length > 0) els.llmProvider.selectedIndex = 0;
}

async function loadLlmSettings() {
  try {
    const res = await fetch('/api/llm/providers');
    if (res.ok) {
      const data = await res.json();
      litellmProvidersList = data.providers || [];
      const datalist = $('providerList');
      if (datalist) {
        datalist.innerHTML = '';
        litellmProvidersList.forEach(p => {
          const opt = document.createElement('option');
          opt.value = p;
          datalist.appendChild(opt);
        });
      }
    }
  } catch (e) { console.error('Failed to fetch litellm providers', e); }

  // Load custom added providers from local storage
  try {
    const customStr = localStorage.getItem('custom_added_providers');
    if (customStr) {
      const customAdded = JSON.parse(customStr);
      if (Array.isArray(customAdded)) {
        customAdded.forEach(p => {
          if (!ALL_PROVIDERS.includes(p)) ALL_PROVIDERS.push(p);
        });
      }
    }
  } catch (err) { console.warn('Failed to load custom providers:', err); }

  try {
    const res = await fetch('/api/config');
    if (res.ok) {
      const backendCfg = await res.json();
      Object.keys(backendCfg).forEach(k => {
        if (k.endsWith('_API_KEY')) {
          const prov = k.replace('_API_KEY', '').toLowerCase();
          localStorage.setItem(`api_key_${prov}`, backendCfg[k]);
          if (!ALL_PROVIDERS.includes(prov)) ALL_PROVIDERS.push(prov);
        }
      });
      if (backendCfg.OLLAMA_BASE_URL) {
        localStorage.setItem('api_url_ollama', backendCfg.OLLAMA_BASE_URL);
        if (!ALL_PROVIDERS.includes('ollama')) ALL_PROVIDERS.push('ollama');
      }
      if (backendCfg.CUSTOM_BASE_URL) {
        localStorage.setItem('api_url_custom', backendCfg.CUSTOM_BASE_URL);
        if (!ALL_PROVIDERS.includes('custom')) ALL_PROVIDERS.push('custom');
      }
    }
  } catch (err) { console.warn('Failed to load config:', err); }

  const savedCooldown = localStorage.getItem('llm_cooldown') || '5';
  populateProvidersDropdown();
  await populateModels(els.llmProvider.value);
  els.cooldown.value = savedCooldown;
  els.cooldownVal.textContent = savedCooldown;
  syncActiveApiKey();
}

function populateSettingsModal() {
  const container = $('dynamicProvidersList');
  if (!container) return;
  container.innerHTML = '';

  ALL_PROVIDERS.forEach(p => {
    const isOllama = (p === 'ollama');
    const isCustom = (p === 'custom');
    const isDefault = DEFAULT_PROVIDERS.includes(p);
    
    let removeBtnHtml = '';
    if (!isDefault) {
      removeBtnHtml = `
        <button class="btn-xs remove-custom-provider" data-provider="${p}" title="Remove provider" style="padding: 2px 6px; font-size: 0.65rem; color: var(--rose); border-color: rgba(239, 68, 68, 0.25); background: rgba(239, 68, 68, 0.05); margin-right: 8px; cursor: pointer; border-radius: var(--r-sm);">
          ✕ Remove
        </button>
      `;
    }

    let inputHtml = '';
    if (isOllama) {
      const url = localStorage.getItem('api_url_ollama') || 'http://localhost:11434';
      inputHtml = `<input type="text" id="url_${p}" class="field-input setting-key" placeholder="http://localhost:11434" value="${url}" style="flex: 1;" />`;
    } else if (isCustom) {
      const url = localStorage.getItem('api_url_custom') || 'https://api.openai.com/v1';
      const key = localStorage.getItem('api_key_custom') || '';
      inputHtml = `
        <input type="text" id="url_${p}" class="field-input setting-key" placeholder="Base URL" value="${url}" style="flex: 1;" />
        <input type="password" id="key_${p}" class="field-input setting-key" placeholder="API Key" value="${key}" style="flex: 1;" />
      `;
    } else {
      const key = localStorage.getItem(`api_key_${p}`) || '';
      inputHtml = `
        <input type="password" id="key_${p}" class="field-input setting-key" placeholder="Enter key..." value="${key}" style="flex: 1;" />
        <button class="btn-eye toggle-setting-key" title="Show/hide key">👁</button>
      `;
    }

    const isShown = localStorage.getItem(`show_provider_${p}`) !== 'false';
    const row = document.createElement('div');
    row.className = 'setting-row';
    row.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <label class="field-label">${p.toUpperCase()} ${isOllama ? 'URL' : 'API Key'}</label>
        <div style="display:flex;align-items:center;gap:6px;">
          ${removeBtnHtml}
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.75rem;color:#a1a1aa;cursor:pointer;">
            <input type="checkbox" id="show_${p}" class="setting-show-checkbox" ${isShown ? 'checked' : ''} /> Show in sidebar
          </label>
        </div>
      </div>
      <div class="key-input-wrap">
        ${inputHtml}
      </div>
      <div class="individual-status" id="status_${p}" style="font-size:0.72rem;margin-top:6px;min-height:14px;color:#71717a;"></div>
    `;
    container.appendChild(row);
  });
  
  container.querySelectorAll('.toggle-setting-key').forEach(btn => {
    btn.addEventListener('click', e => {
      e.preventDefault();
      const input = btn.previousElementSibling;
      if (input) input.type = input.type === 'password' ? 'text' : 'password';
    });
  });

  container.querySelectorAll('.remove-custom-provider').forEach(btn => {
    btn.addEventListener('click', async e => {
      e.preventDefault();
      const p = btn.getAttribute('data-provider');
      if (confirm(`Are you sure you want to remove the provider "${p.toUpperCase()}"?`)) {
        ALL_PROVIDERS = ALL_PROVIDERS.filter(x => x !== p);
        
        let customStr = localStorage.getItem('custom_added_providers');
        if (customStr) {
          let customAdded = JSON.parse(customStr);
          customAdded = customAdded.filter(x => x !== p);
          localStorage.setItem('custom_added_providers', JSON.stringify(customAdded));
        }
        
        localStorage.removeItem(`api_key_${p}`);
        localStorage.removeItem(`show_provider_${p}`);
        
        const fd = new FormData();
        fd.append('provider', p);
        fd.append('api_key', '');
        await fetch('/api/config', { method: 'POST', body: fd });
        
        populateSettingsModal();
        populateProvidersDropdown();
        syncActiveApiKey();
        toast(`Removed provider ${p.toUpperCase()}`, 'success');
      }
    });
  });

  const cooldown = localStorage.getItem('llm_cooldown') || '5';
  els.settingsCooldown.value = cooldown;
  els.settingsCooldownVal.textContent = cooldown;

  const featKeys = [
    ['featExportPdf', 'feat_export_pdf'],
    ['featExportPptx', 'feat_export_pptx'],
    ['featExportNotebook', 'feat_export_notebook'],
    ['featReRun', 'feat_rerun'],
    ['featShareDiscord', 'feat_share_discord'],
    ['featDownloadCsv', 'feat_download_csv']
  ];
  featKeys.forEach(([elemId, storageKey]) => {
    const el = document.getElementById(elemId);
    if (el) el.checked = localStorage.getItem(storageKey) !== 'false';
  });
}

if ($('addProviderBtn')) {
  $('addProviderBtn').addEventListener('click', () => {
    const input = $('providerSearchInput');
    if (!input) return;
    const p = input.value.trim().toLowerCase();
    if (!p) return;
    if (!ALL_PROVIDERS.includes(p)) {
      ALL_PROVIDERS.push(p);
      localStorage.setItem(`show_provider_${p}`, 'true');
      
      // Persist in custom added providers list
      let customAdded = [];
      const customStr = localStorage.getItem('custom_added_providers');
      if (customStr) {
        try { customAdded = JSON.parse(customStr); } catch(err){}
      }
      if (!customAdded.includes(p)) {
        customAdded.push(p);
        localStorage.setItem('custom_added_providers', JSON.stringify(customAdded));
      }
      
      populateSettingsModal();
      input.value = '';
    } else {
      toast('Provider already in list', 'info');
    }
  });
}

async function saveSettingsModal() {
  const promises = [];
  
  ALL_PROVIDERS.forEach(p => {
    const showCheck = $('show_' + p);
    if (showCheck) localStorage.setItem(`show_provider_${p}`, showCheck.checked ? 'true' : 'false');
    
    const fd = new FormData();
    fd.append('provider', p);
    
    if (p === 'ollama') {
      const url = $('url_' + p)?.value.trim() || '';
      localStorage.setItem('api_url_ollama', url);
      fd.append('base_url', url);
    } else if (p === 'custom') {
      const url = $('url_' + p)?.value.trim() || '';
      const key = $('key_' + p)?.value.trim() || '';
      localStorage.setItem('api_url_custom', url);
      localStorage.setItem('api_key_custom', key);
      fd.append('base_url', url);
      fd.append('api_key', key);
    } else {
      const key = $('key_' + p)?.value.trim() || '';
      localStorage.setItem(`api_key_${p}`, key);
      fd.append('api_key', key);
    }
    promises.push(fetch('/api/config', { method: 'POST', body: fd }));
  });

  await Promise.allSettled(promises);
  
  const cooldown = els.settingsCooldown.value;
  localStorage.setItem('llm_cooldown', cooldown);
  els.cooldown.value = cooldown;
  els.cooldownVal.textContent = cooldown;

  const featKeys = [
    ['featExportPdf', 'feat_export_pdf'],
    ['featExportPptx', 'feat_export_pptx'],
    ['featExportNotebook', 'feat_export_notebook'],
    ['featReRun', 'feat_rerun'],
    ['featShareDiscord', 'feat_share_discord'],
    ['featDownloadCsv', 'feat_download_csv']
  ];
  featKeys.forEach(([elemId, storageKey]) => {
    const el = document.getElementById(elemId);
    if (el) localStorage.setItem(storageKey, el.checked ? 'true' : 'false');
  });

  updateSidebarProjectActionsVisibility();
  populateProvidersDropdown();
  syncActiveApiKey();
  toast('Settings saved permanently!', 'success');
  els.settingsModal.classList.add('hidden');
}

// Integrations & settings load function
async function loadIntegrationSettings(skipToast = false) {
  try {
    const res = await fetch('/api/config');
    if (!res.ok) return;
    const cfg = await res.json();
    
    // Load SMTP Accounts
    state.smtpAccounts = cfg.SMTP_ACCOUNTS || [];
    renderSmtpAccountsList();
    
    // Load Slack
    const slackEnabled = !!cfg.AUTOMATION_SLACK_ENABLED;
    const slackEnabledInput = document.getElementById('intSlackEnabled');
    if (slackEnabledInput) slackEnabledInput.checked = slackEnabled;
    const slackWebhookInput = document.getElementById('intSlackWebhookUrl');
    if (slackWebhookInput) slackWebhookInput.value = cfg.SLACK_WEBHOOK_URL || '';
    const slackSummaryInput = document.getElementById('intSlackSendSummary');
    if (slackSummaryInput) slackSummaryInput.checked = cfg.SLACK_SEND_SUMMARY !== false;
    
    // Load Discord
    const discordEnabledInput = document.getElementById('intDiscordEnabled');
    if (discordEnabledInput) discordEnabledInput.checked = !!cfg.AUTOMATION_DISCORD_ENABLED;
    const separate = !!cfg.DISCORD_SEPARATE_CHANNELS;
    const discordChannelMode = document.getElementById('intDiscordChannelMode');
    if (discordChannelMode) discordChannelMode.value = separate ? 'separate' : 'same';
    document.getElementById('discordSingleChannelGroup')?.classList.toggle('hidden', separate);
    document.getElementById('discordSeparateChannelsGroup')?.classList.toggle('hidden', !separate);
    
    const discordWebhookInput = document.getElementById('intDiscordWebhookUrl');
    if (discordWebhookInput) discordWebhookInput.value = cfg.DISCORD_WEBHOOK_URL || '';
    const discordCleaningInput = document.getElementById('intDiscordCleaningEnabled');
    if (discordCleaningInput) discordCleaningInput.checked = !!cfg.DISCORD_CLEANING_ENABLED;
    const discordCleaningUrlInput = document.getElementById('intDiscordCleaningUrl');
    if (discordCleaningUrlInput) discordCleaningUrlInput.value = cfg.DISCORD_CLEANING_URL || '';
    const discordRelationsInput = document.getElementById('intDiscordRelationsEnabled');
    if (discordRelationsInput) discordRelationsInput.checked = !!cfg.DISCORD_RELATIONS_ENABLED;
    const discordRelationsUrlInput = document.getElementById('intDiscordRelationsUrl');
    if (discordRelationsUrlInput) discordRelationsUrlInput.value = cfg.DISCORD_RELATIONS_URL || '';
    const discordInsightsInput = document.getElementById('intDiscordInsightsEnabled');
    if (discordInsightsInput) discordInsightsInput.checked = !!cfg.DISCORD_INSIGHTS_ENABLED;
    const discordInsightsUrlInput = document.getElementById('intDiscordInsightsUrl');
    if (discordInsightsUrlInput) discordInsightsUrlInput.value = cfg.DISCORD_INSIGHTS_URL || '';
    const discordVizInput = document.getElementById('intDiscordVisualizationEnabled');
    if (discordVizInput) discordVizInput.checked = !!cfg.DISCORD_VISUALIZATION_ENABLED;
    const discordVizUrlInput = document.getElementById('intDiscordVisualizationUrl');
    if (discordVizUrlInput) discordVizUrlInput.value = cfg.DISCORD_VISUALIZATION_URL || '';
    
    const discordUsernameInput = document.getElementById('intDiscordUsername');
    if (discordUsernameInput) discordUsernameInput.value = cfg.DISCORD_USERNAME || '';
    const discordAvatarInput = document.getElementById('intDiscordAvatar');
    if (discordAvatarInput) discordAvatarInput.value = cfg.DISCORD_AVATAR_URL || '';
    
    const color = cfg.DISCORD_EMBED_COLOR || '#5865F2';
    const discordColorInput = document.getElementById('intDiscordColor');
    if (discordColorInput) discordColorInput.value = color;
    const discordColorPickerInput = document.getElementById('intDiscordColorPicker');
    if (discordColorPickerInput) discordColorPickerInput.value = color.startsWith('#') && color.length === 7 ? color : '#5865F2';
    
    const discordMentionInput = document.getElementById('intDiscordMention');
    if (discordMentionInput) discordMentionInput.value = cfg.DISCORD_MENTION_ROLE || '';
    const discordSummaryInput = document.getElementById('intDiscordSendSummary');
    if (discordSummaryInput) discordSummaryInput.checked = cfg.DISCORD_SEND_SUMMARY !== false;
    const discordPdfInput = document.getElementById('intDiscordAttachPdf');
    if (discordPdfInput) discordPdfInput.checked = cfg.DISCORD_ATTACH_PDF !== false;
    const discordChartsInput = document.getElementById('intDiscordAttachCharts');
    if (discordChartsInput) discordChartsInput.checked = !!cfg.DISCORD_ATTACH_CHARTS;
    const discordStatsInput = document.getElementById('intDiscordToggleStats');
    if (discordStatsInput) discordStatsInput.checked = cfg.DISCORD_TOGGLE_STATS !== false;
    const discordWarningsInput = document.getElementById('intDiscordToggleWarnings');
    if (discordWarningsInput) discordWarningsInput.checked = cfg.DISCORD_TOGGLE_WARNINGS !== false;
    
    // Load Webhook
    const webhookEnabledInput = document.getElementById('intWebhookEnabled');
    if (webhookEnabledInput) webhookEnabledInput.checked = !!cfg.AUTOMATION_WEBHOOK_ENABLED;
    const webhookUrlInput = document.getElementById('intOutboundWebhookUrl');
    if (webhookUrlInput) webhookUrlInput.value = cfg.OUTBOUND_WEBHOOK_URL || '';
    const webhookJsonInput = document.getElementById('intWebhookSendJson');
    if (webhookJsonInput) webhookJsonInput.checked = cfg.WEBHOOK_SEND_JSON !== false;
    const webhookPdfInput = document.getElementById('intWebhookAttachPdf');
    if (webhookPdfInput) webhookPdfInput.checked = cfg.WEBHOOK_ATTACH_PDF !== false;
    
    if (!skipToast) {
      toast('Integrations configuration loaded.', 'info');
    }
  } catch (err) {
    console.error('Failed to load integration settings:', err);
  }
}

// SMTP accounts list rendering
function renderSmtpAccountsList() {
  const listContainer = document.getElementById('intSmtpAccountsList');
  if (!listContainer) return;
  listContainer.innerHTML = '';
  
  if (!state.smtpAccounts || state.smtpAccounts.length === 0) {
    listContainer.innerHTML = `<div style="font-size: 0.75rem; color: var(--text-secondary); text-align: center; padding: 12px;">No SMTP accounts configured yet.</div>`;
    return;
  }
  
  state.smtpAccounts.forEach(acc => {
    const item = document.createElement('div');
    item.style = 'display: flex; justify-content: space-between; align-items: center; background: rgba(255,255,255,0.02); padding: 8px 12px; border-radius: var(--r-sm); border: 1px solid var(--border-low);';
    item.innerHTML = `
      <div>
        <div style="font-size: 0.8rem; font-weight: 700; color: #fff;">${acc.name || 'Unnamed Account'}</div>
        <div style="font-size: 0.68rem; color: var(--text-secondary);">${acc.smtp_user} (${acc.smtp_host}:${acc.smtp_port})</div>
      </div>
      <div style="display: flex; gap: 6px;">
        <button class="btn-xs edit-smtp-btn" data-id="${acc.id}" style="padding: 2px 6px; font-size: 0.65rem; color: var(--cyan); border-color: rgba(6, 182, 212, 0.25); background: rgba(6, 182, 212, 0.05); cursor: pointer; border-radius: var(--r-sm);">Edit</button>
        <button class="btn-xs delete-smtp-btn" data-id="${acc.id}" style="padding: 2px 6px; font-size: 0.65rem; color: var(--rose); border-color: rgba(239, 68, 68, 0.25); background: rgba(239, 68, 68, 0.05); cursor: pointer; border-radius: var(--r-sm);">Delete</button>
      </div>
    `;
    listContainer.appendChild(item);
  });
  
  // Bind actions
  listContainer.querySelectorAll('.edit-smtp-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const id = btn.getAttribute('data-id');
      const acc = state.smtpAccounts.find(x => x.id === id);
      if (acc) {
        document.getElementById('intSmtpAccountId').value = acc.id;
        document.getElementById('intSmtpAccountName').value = acc.name || '';
        document.getElementById('intSmtpHost').value = acc.smtp_host || '';
        document.getElementById('intSmtpPort').value = acc.smtp_port || '587';
        document.getElementById('intSmtpUser').value = acc.smtp_user || '';
        document.getElementById('intSmtpPassword').value = acc.smtp_password || '';
        document.getElementById('intSmtpSender').value = acc.smtp_sender || '';
        const secureSelect = document.getElementById('intSmtpSecure');
        if (secureSelect) secureSelect.value = acc.smtp_secure ? 'true' : 'false';
        
        const formTitle = document.getElementById('smtpFormTitle');
        if (formTitle) formTitle.textContent = 'Edit SMTP Account:';
        const saveBtn = document.getElementById('saveIntSmtpBtn');
        if (saveBtn) saveBtn.textContent = 'Save Account';
        document.getElementById('cancelEditSmtpBtn')?.classList.remove('hidden');
      }
    });
  });
  
  listContainer.querySelectorAll('.delete-smtp-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const id = btn.getAttribute('data-id');
      if (confirm('Are you sure you want to delete this SMTP account?')) {
        state.smtpAccounts = state.smtpAccounts.filter(x => x.id !== id);
        await saveSmtpAccountsToBackend();
        renderSmtpAccountsList();
        toast('SMTP Account deleted successfully.', 'success');
      }
    });
  });
}

function clearSmtpForm() {
  document.getElementById('intSmtpAccountId').value = '';
  document.getElementById('intSmtpAccountName').value = '';
  document.getElementById('intSmtpHost').value = '';
  document.getElementById('intSmtpPort').value = '587';
  document.getElementById('intSmtpUser').value = '';
  document.getElementById('intSmtpPassword').value = '';
  document.getElementById('intSmtpSender').value = '';
  const secureSelect = document.getElementById('intSmtpSecure');
  if (secureSelect) secureSelect.value = 'false';
  
  const formTitle = document.getElementById('smtpFormTitle');
  if (formTitle) formTitle.textContent = 'Add SMTP Account:';
  const saveBtn = document.getElementById('saveIntSmtpBtn');
  if (saveBtn) saveBtn.textContent = 'Add Account';
  document.getElementById('cancelEditSmtpBtn')?.classList.add('hidden');
}

async function saveSmtpAccountsToBackend() {
  await fetch('/api/config', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      SMTP_ACCOUNTS: state.smtpAccounts
    })
  });
}

// Integration configuration save
async function saveIntegrationSettings(intType) {
  const fd = new FormData();
  if (intType === 'slack') {
    fd.append('automation_slack_enabled', $('intSlackEnabled').checked ? 'true' : 'false');
    fd.append('slack_webhook_url', $('intSlackWebhookUrl').value.trim());
    fd.append('slack_send_summary', $('intSlackSendSummary').checked ? 'true' : 'false');
  } else if (intType === 'discord') {
    fd.append('automation_discord_enabled', $('intDiscordEnabled').checked ? 'true' : 'false');
    fd.append('discord_separate_channels', $('intDiscordChannelMode').value === 'separate' ? 'true' : 'false');
    fd.append('discord_webhook_url', $('intDiscordWebhookUrl').value.trim());
    fd.append('discord_cleaning_enabled', $('intDiscordCleaningEnabled').checked ? 'true' : 'false');
    fd.append('discord_cleaning_url', $('intDiscordCleaningUrl').value.trim());
    fd.append('discord_relations_enabled', $('intDiscordRelationsEnabled').checked ? 'true' : 'false');
    fd.append('discord_relations_url', $('intDiscordRelationsUrl').value.trim());
    fd.append('discord_insights_enabled', $('intDiscordInsightsEnabled').checked ? 'true' : 'false');
    fd.append('discord_insights_url', $('intDiscordInsightsUrl').value.trim());
    fd.append('discord_visualization_enabled', $('intDiscordVisualizationEnabled').checked ? 'true' : 'false');
    fd.append('discord_visualization_url', $('intDiscordVisualizationUrl').value.trim());
    fd.append('discord_username', $('intDiscordUsername').value.trim());
    fd.append('discord_avatar_url', $('intDiscordAvatar').value.trim());
    fd.append('discord_embed_color', $('intDiscordColor').value.trim());
    fd.append('discord_mention_role', $('intDiscordMention').value.trim());
    fd.append('discord_send_summary', $('intDiscordSendSummary').checked ? 'true' : 'false');
    fd.append('discord_attach_pdf', $('intDiscordAttachPdf').checked ? 'true' : 'false');
    fd.append('discord_attach_charts', $('intDiscordAttachCharts').checked ? 'true' : 'false');
    fd.append('discord_toggle_stats', $('intDiscordToggleStats').checked ? 'true' : 'false');
    fd.append('discord_toggle_warnings', $('intDiscordToggleWarnings').checked ? 'true' : 'false');
  } else if (intType === 'webhook') {
    fd.append('automation_webhook_enabled', $('intWebhookEnabled').checked ? 'true' : 'false');
    fd.append('outbound_webhook_url', $('intOutboundWebhookUrl').value.trim());
    fd.append('webhook_send_json', $('intWebhookSendJson').checked ? 'true' : 'false');
    fd.append('webhook_attach_pdf', $('intWebhookAttachPdf').checked ? 'true' : 'false');
  }

  try {
    const res = await fetch('/api/config/automation', {
      method: 'POST',
      body: fd
    });
    if (res.ok) {
      toast(`${intType.toUpperCase()} settings saved successfully!`, 'success');
      await loadIntegrationSettings(true); // reload silently
    } else {
      toast(`Failed to save ${intType.toUpperCase()} settings.`, 'error');
    }
  } catch (err) {
    toast(`Error saving settings: ${err.message}`, 'error');
  }
}

// Active tab indicator slider helper
function updateTabIndicator(activeBtn) {
  const tabIndicator = document.querySelector('.settings-tab-indicator');
  if (tabIndicator && activeBtn) {
    const parentTop = activeBtn.parentElement.getBoundingClientRect().top;
    const btnRect = activeBtn.getBoundingClientRect();
    tabIndicator.style.top = `${btnRect.top - parentTop}px`;
    tabIndicator.style.height = `${btnRect.height}px`;
    tabIndicator.style.opacity = '1';
  }
}

if (els.sidebarSettingsBtn) {
  els.sidebarSettingsBtn.addEventListener('click', () => {
    try {
      populateSettingsModal();
      loadIntegrationSettings();
    } catch (e) {
      if (typeof toast === 'function') {
        toast('Error in settings: ' + e.message, 'error');
      } else {
        alert('Error: ' + e.message);
      }
    }
    els.settingsModal.classList.remove('hidden');
    setTimeout(() => {
      const activeTabBtn = document.querySelector('.settings-sidebar-tabs button.settings-tab-btn.active');
      if (activeTabBtn) {
        updateTabIndicator(activeTabBtn);
      }
    }, 50);
  });
}
if (els.closeSettingsModal) {
  els.closeSettingsModal.addEventListener('click', () => els.settingsModal.classList.add('hidden'));
}
if (els.cancelSettingsBtn) {
  els.cancelSettingsBtn.addEventListener('click', () => els.settingsModal.classList.add('hidden'));
}
if (els.settingsModal) {
  els.settingsModal.addEventListener('click', e => {
    if (e.target === els.settingsModal) els.settingsModal.classList.add('hidden');
  });
}
if (els.saveSettingsBtn) {
  els.saveSettingsBtn.addEventListener('click', saveSettingsModal);
}
if (els.settingsCooldown) {
  els.settingsCooldown.addEventListener('input', () => {
    els.settingsCooldownVal.textContent = els.settingsCooldown.value;
  });
}

// User Guide Modal Listeners
if (els.sidebarGuideBtn) {
  els.sidebarGuideBtn.addEventListener('click', () => {
    if (els.guideModal) els.guideModal.classList.remove('hidden');
  });
}
if (els.closeGuideModal) {
  els.closeGuideModal.addEventListener('click', () => {
    if (els.guideModal) els.guideModal.classList.add('hidden');
  });
}
if (els.closeGuideBtn) {
  els.closeGuideBtn.addEventListener('click', () => {
    if (els.guideModal) els.guideModal.classList.add('hidden');
  });
}
if (els.guideModal) {
  els.guideModal.addEventListener('click', e => {
    if (e.target === els.guideModal) els.guideModal.classList.add('hidden');
  });
}

// User Guide tab switching listeners
const guideTabButtons = document.querySelectorAll('.guide-sidebar-tabs button.guide-modal-tab-btn');
guideTabButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    const tabName = btn.getAttribute('data-guide-tab');
    guideTabButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    document.querySelectorAll('.guide-modal-panel').forEach(panel => {
      panel.classList.remove('active');
    });
    const activePanel = document.getElementById(`guideTab-${tabName}`);
    if (activePanel) {
      activePanel.classList.add('active');
    }
  });
});

// Search filter in User Guide manual
if (els.docsSearchInput) {
  els.docsSearchInput.addEventListener('input', () => {
    const query = els.docsSearchInput.value.trim().toLowerCase();
    guideTabButtons.forEach(btn => {
      if (!query) {
        btn.style.display = 'flex';
        return;
      }
      const tabName = btn.getAttribute('data-guide-tab');
      const panel = document.getElementById(`guideTab-${tabName}`);
      const text = (btn.textContent + ' ' + (panel ? panel.textContent : '')).toLowerCase();
      btn.style.display = text.includes(query) ? 'flex' : 'none';
    });
  });
}

// Settings vertical tab switching click listeners
const settingsTabButtons = document.querySelectorAll('.settings-sidebar-tabs button.settings-tab-btn');
settingsTabButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    const tabName = btn.getAttribute('data-settings-tab');
    settingsTabButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    
    document.querySelectorAll('.settings-tab-panel').forEach(panel => {
      panel.classList.add('hidden');
    });
    const activePanel = document.getElementById(`settingsTab-${tabName}`);
    if (activePanel) activePanel.classList.remove('hidden');
    updateTabIndicator(btn);
  });
});

// Horizontal Integration sub-tabs switching click listeners
const intTabButtons = document.querySelectorAll('.modal-integrations-tabs button.modal-int-tab-btn');
intTabButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    const intType = btn.getAttribute('data-int-type');
    intTabButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    
    document.querySelectorAll('.modal-int-panel').forEach(panel => {
      panel.classList.add('hidden');
    });
    const activePanel = document.getElementById(`modalIntPanel-${intType}`);
    if (activePanel) activePanel.classList.remove('hidden');
  });
});

// Discord channel mode toggle
const discordChannelMode = document.getElementById('intDiscordChannelMode');
if (discordChannelMode) {
  discordChannelMode.addEventListener('change', () => {
    const isSeparate = discordChannelMode.value === 'separate';
    document.getElementById('discordSingleChannelGroup')?.classList.toggle('hidden', isSeparate);
    document.getElementById('discordSeparateChannelsGroup')?.classList.toggle('hidden', !isSeparate);
  });
}

// Discord color picker sync
const discordColor = document.getElementById('intDiscordColor');
const discordColorPicker = document.getElementById('intDiscordColorPicker');
if (discordColorPicker && discordColor) {
  discordColorPicker.addEventListener('input', () => {
    discordColor.value = discordColorPicker.value;
  });
  discordColor.addEventListener('change', () => {
    const hex = discordColor.value.trim();
    if (hex.startsWith('#') && hex.length === 7) {
      discordColorPicker.value = hex;
    }
  });
}

// SMTP form action listeners
document.getElementById('cancelEditSmtpBtn')?.addEventListener('click', (e) => {
  e.preventDefault();
  clearSmtpForm();
});

document.getElementById('saveIntSmtpBtn')?.addEventListener('click', async (e) => {
  e.preventDefault();
  const id = document.getElementById('intSmtpAccountId').value;
  const name = document.getElementById('intSmtpAccountName').value.trim();
  const host = document.getElementById('intSmtpHost').value.trim();
  const port = document.getElementById('intSmtpPort').value.trim();
  const user = document.getElementById('intSmtpUser').value.trim();
  const password = document.getElementById('intSmtpPassword').value.trim();
  const sender = document.getElementById('intSmtpSender').value.trim();
  const secureSelect = document.getElementById('intSmtpSecure');
  const secure = secureSelect ? secureSelect.value === 'true' : false;
  
  if (!name || !host || !port || !user || !password) {
    toast('Please fill all required SMTP fields', 'error');
    return;
  }
  
  const accountData = {
    id: id || 'smtp_' + Date.now(),
    name,
    smtp_host: host,
    smtp_port: parseInt(port),
    smtp_user: user,
    smtp_password: password,
    smtp_sender: sender || user,
    smtp_secure: secure
  };
  
  if (id) {
    const idx = state.smtpAccounts.findIndex(x => x.id === id);
    if (idx !== -1) state.smtpAccounts[idx] = accountData;
  } else {
    state.smtpAccounts.push(accountData);
  }
  
  try {
    await saveSmtpAccountsToBackend();
    clearSmtpForm();
    renderSmtpAccountsList();
    toast('SMTP Account saved successfully', 'success');
  } catch (err) {
    toast('Failed to save SMTP account: ' + err.message, 'error');
  }
});

document.getElementById('testIntSmtpBtn')?.addEventListener('click', async (e) => {
  e.preventDefault();
  const host = document.getElementById('intSmtpHost').value.trim();
  const port = document.getElementById('intSmtpPort').value.trim();
  const user = document.getElementById('intSmtpUser').value.trim();
  const password = document.getElementById('intSmtpPassword').value.trim();
  const sender = document.getElementById('intSmtpSender').value.trim();
  const secureSelect = document.getElementById('intSmtpSecure');
  const secure = secureSelect ? secureSelect.value === 'true' : false;
  
  if (!host || !port || !user || !password) {
    toast('Please fill SMTP settings to test connection', 'error');
    return;
  }
  
  const recipient = await customPrompt('Enter test recipient email address:', user, 'test@example.com', 'Test SMTP Connection');
  if (!recipient) return;
  
  toast('Testing SMTP connection...', 'info');
  try {
    const fd = new FormData();
    fd.append('smtp_host', host);
    fd.append('smtp_port', port);
    fd.append('smtp_user', user);
    fd.append('smtp_password', password);
    fd.append('smtp_sender', sender || user);
    fd.append('smtp_recipient', recipient);
    fd.append('smtp_secure', secure ? 'true' : 'false');
    
    const res = await fetch('/api/integrations/test/email', {
      method: 'POST',
      body: fd
    });
    const data = await res.json();
    if (res.ok && data.status === 'success') {
      toast('SMTP test email sent successfully!', 'success');
    } else {
      toast('SMTP test failed: ' + (data.detail || 'check settings'), 'error');
    }
  } catch (err) {
    toast('SMTP test request failed: ' + err.message, 'error');
  }
});

// Integration save & test buttons
document.getElementById('saveIntSlackBtn')?.addEventListener('click', (e) => {
  e.preventDefault();
  saveIntegrationSettings('slack');
});
document.getElementById('testIntSlackBtn')?.addEventListener('click', async (e) => {
  e.preventDefault();
  const url = document.getElementById('intSlackWebhookUrl').value.trim();
  if (!url) {
    toast('Please enter Slack Webhook URL to test connection', 'error');
    return;
  }
  toast('Testing Slack webhook...', 'info');
  try {
    const fd = new FormData();
    fd.append('webhook_url', url);
    const res = await fetch('/api/integrations/test/slack', { method: 'POST', body: fd });
    const data = await res.json();
    if (res.ok && data.status === 'success') {
      toast('Slack test message sent successfully!', 'success');
    } else {
      toast('Slack test failed: ' + (data.detail || 'check webhook URL'), 'error');
    }
  } catch (err) {
    toast('Slack test request failed: ' + err.message, 'error');
  }
});

document.getElementById('saveIntDiscordBtn')?.addEventListener('click', (e) => {
  e.preventDefault();
  saveIntegrationSettings('discord');
});
document.getElementById('testIntDiscordBtn')?.addEventListener('click', async (e) => {
  e.preventDefault();
  const channelMode = document.getElementById('intDiscordChannelMode').value;
  let url = '';
  if (channelMode === 'separate') {
    if (document.getElementById('intDiscordInsightsEnabled').checked) {
      url = document.getElementById('intDiscordInsightsUrl').value.trim();
    } else if (document.getElementById('intDiscordVisualizationEnabled').checked) {
      url = document.getElementById('intDiscordVisualizationUrl').value.trim();
    } else if (document.getElementById('intDiscordCleaningEnabled').checked) {
      url = document.getElementById('intDiscordCleaningUrl').value.trim();
    } else if (document.getElementById('intDiscordRelationsEnabled').checked) {
      url = document.getElementById('intDiscordRelationsUrl').value.trim();
    }
    if (!url) {
      url = document.getElementById('intDiscordInsightsUrl').value.trim() ||
            document.getElementById('intDiscordVisualizationUrl').value.trim() ||
            document.getElementById('intDiscordCleaningUrl').value.trim() ||
            document.getElementById('intDiscordRelationsUrl').value.trim();
    }
  } else {
    url = document.getElementById('intDiscordWebhookUrl').value.trim();
  }
  
  if (!url) {
    toast('Please enter a Discord Webhook URL to test connection', 'error');
    return;
  }
  toast('Testing Discord webhook...', 'info');
  try {
    const fd = new FormData();
    fd.append('webhook_url', url);
    fd.append('discord_username', document.getElementById('intDiscordUsername').value.trim());
    fd.append('discord_avatar_url', document.getElementById('intDiscordAvatar').value.trim());
    fd.append('discord_embed_color', document.getElementById('intDiscordColor').value.trim());
    fd.append('discord_mention_role', document.getElementById('intDiscordMention').value.trim());
    fd.append('discord_send_summary', document.getElementById('intDiscordSendSummary').checked ? 'true' : 'false');
    fd.append('discord_attach_pdf', 'false');
    
    const res = await fetch('/api/integrations/test/discord', { method: 'POST', body: fd });
    const data = await res.json();
    if (res.ok && data.status === 'success') {
      toast('Discord test embed sent successfully!', 'success');
    } else {
      toast('Discord test failed: ' + (data.detail || 'check webhook URL'), 'error');
    }
  } catch (err) {
    toast('Discord test request failed: ' + err.message, 'error');
  }
});

document.getElementById('saveIntWebhookBtn')?.addEventListener('click', (e) => {
  e.preventDefault();
  saveIntegrationSettings('webhook');
});
document.getElementById('testIntWebhookBtn')?.addEventListener('click', async (e) => {
  e.preventDefault();
  const url = document.getElementById('intOutboundWebhookUrl').value.trim();
  if (!url) {
    toast('Please enter Webhook Endpoint URL to test connection', 'error');
    return;
  }
  toast('Testing custom webhook...', 'info');
  try {
    const fd = new FormData();
    fd.append('webhook_url', url);
    const res = await fetch('/api/integrations/test/webhook', { method: 'POST', body: fd });
    const data = await res.json();
    if (res.ok && data.status === 'success') {
      toast('Custom Webhook test connection successful!', 'success');
    } else {
      toast('Custom Webhook test failed: ' + (data.detail || 'check URL'), 'error');
    }
  } catch (err) {
    toast('Webhook test request failed: ' + err.message, 'error');
  }
});

// Email Share Modal Event Listeners
document.getElementById('closeEmailShareModalBtn')?.addEventListener('click', () => {
  document.getElementById('emailShareModal').classList.add('hidden');
});
document.getElementById('emailShareCancelBtn')?.addEventListener('click', () => {
  document.getElementById('emailShareModal').classList.add('hidden');
});
document.getElementById('emailShareConfirmBtn')?.addEventListener('click', async () => {
  const sessionId = state.activeProject?.session_id;
  if (!sessionId) {
    toast('No active project session found.', 'error');
    return;
  }
  
  const smtpAccountId = document.getElementById('emailShareSmtpSelect').value;
  const recipientEmail = document.getElementById('emailShareRecipientInput').value.trim();
  const subject = document.getElementById('emailShareSubjectInput').value.trim();
  const sendPdf = document.getElementById('emailShareSendPdf').checked;
  const sendInsights = document.getElementById('emailShareSendInsights').checked;
  
  if (!recipientEmail) {
    toast('Please enter a recipient email address.', 'error');
    return;
  }
  
  toast('Sending email report...', 'info');
  try {
    const fd = new FormData();
    fd.append('session_id', sessionId);
    if (smtpAccountId) fd.append('smtp_account_id', smtpAccountId);
    fd.append('recipient_email', recipientEmail);
    fd.append('subject', subject);
    fd.append('send_pdf', sendPdf ? 'true' : 'false');
    fd.append('send_insights', sendInsights ? 'true' : 'false');
    
    const res = await fetch('/api/share/email', {
      method: 'POST',
      body: fd
    });
    const data = await res.json();
    if (res.ok && data.status === 'success') {
      toast('Email report sent successfully!', 'success');
      document.getElementById('emailShareModal').classList.add('hidden');
    } else {
      toast('Failed to send email: ' + (data.detail || 'check server logs'), 'error');
    }
  } catch (err) {
    toast('Email share request failed: ' + err.message, 'error');
  }
});

// ────────────────────────────────────────────────────────────────────────────
// LLM Provider & Model selector
// ────────────────────────────────────────────────────────────────────────────
// Substrings that identify non-text models (voice, image, embedding, etc.)
const _EXCLUDE_MODEL_PATTERNS = [
  'tts', 'whisper', 'audio', 'speech', 'realtime',
  'dall-e', 'stable-diffusion', 'diffusion', 'imagen', 'image-generation',
  'embed', 'ada-002', 'text-embedding', 'search-', 'embedding', 'encoder',
  'moderation', 'content-filter', 'shield', 'guard',
  'code-davinci', 'code-cushman', 'davinci-edit', 'text-davinci-edit',
  'text-ada', 'text-babbage', 'text-curie',
  'babbage-002', 'davinci-002',
  'text-davinci-001', 'text-davinci-002', 'text-davinci-003',
  'computer-use', 'ft:davinci', 'ft:babbage', 'ft:curie', 'ft:ada',
  'transcription', 'translation',
  'rerank', 'clip', 'vit', 'siglip',
  'deplot', 'starcoder', 'codeclippy', 'fuyu', 'neva', 'kosmos', 'paligemma', 'nvaie', 'canvas', 'eval',
  
  // Legacy / Date-suffixed models
  '-0301', '-0613', '-1106', '-0125', '-0518', '-0829', '-0913',
  'gpt-4-0', 'gpt-4-32k', 'gpt-3.5-turbo-16k',
  'claude-2', 'claude-instant',
  'llama-2',
  'gemini-1.0', 'mistral-tiny', 'mistral-medium'
];
function _isTextModel(name) {
  const low = name.toLowerCase();
  if (low === 'nvidia_nim/mistralai/mistral-large' || low === 'mistralai/mistral-large') {
    return false;
  }
  return !_EXCLUDE_MODEL_PATTERNS.some(pat => low.includes(pat));
}

async function populateModels(provider) {
  if (!provider) return;
  const listEl = $('modelList');
  if (!listEl) return;
  
  listEl.innerHTML = '';
  els.llmModel.value = 'Fetching...';
  
  try {
    const key = getSavedKey(provider);
    const res = await fetch(`/api/llm/providers/${provider}/models?api_key=${encodeURIComponent(key)}`);
    let models = [];
    if (res.ok) {
      const data = await res.json();
      models = data.models || [];
    }
    
    // Use hardcoded MODEL_OPTIONS only as a fallback if the server query returned no models
    if (models.length === 0 && typeof MODEL_OPTIONS !== 'undefined' && MODEL_OPTIONS[provider]) {
      models = MODEL_OPTIONS[provider];
    }

    // Filter: keep only text-to-text chat/completion models
    models = models.filter(_isTextModel);

    // Sort: Pin active top-tier chat & reasoning models to the very top
    const featuredKeywords = [
      'llama-3.3-70b', 'llama-3.1-8b', 'llama-3.1-70b', 'nemotron-70b',
      'llama-3.1', 'llama-3.2', 'llama-3.3', 'deepseek-r1', 'deepseek-chat',
      'mistral-large', 'mistral-small', 'gemma-2-27b', 'gemma-2-9b',
      'qwen2.5-72b', 'qwen2-7b', 'gpt-4o', 'claude-3-5-sonnet',
      'gemini-1.5-flash', 'gemini-1.5-pro', 'command-r'
    ];

    models.sort((a, b) => {
      const lowA = a.toLowerCase();
      const lowB = b.toLowerCase();
      
      let idxA = featuredKeywords.findIndex(kw => lowA.includes(kw));
      let idxB = featuredKeywords.findIndex(kw => lowB.includes(kw));
      
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return lowA.localeCompare(lowB);
    });
    
    // Allow custom models typed by user to be saved locally
    const saved = localStorage.getItem('llm_model');
    if (saved && provider === localStorage.getItem('llm_provider')) {
      if (!models.includes(saved)) {
        models.unshift(saved); // Make sure the user's custom saved model is at the top
      }
    }
    
    models.forEach(m => {
      const opt = document.createElement('option');
      opt.value = m;
      listEl.appendChild(opt);
    });
    
    if (saved && provider === localStorage.getItem('llm_provider')) {
      els.llmModel.value = saved;
    } else {
      els.llmModel.value = models.length ? models[0] : '';
    }
    checkOllamaModelWarning();
  } catch (e) {
    els.llmModel.value = '';
    checkOllamaModelWarning();
  }
}

function checkOllamaModelWarning() {
  const provider = els.llmProvider ? els.llmProvider.value : '';
  const model = els.llmModel ? els.llmModel.value.trim() : '';
  const warningBox = $('ollamaWarning');
  const warningText = $('ollamaWarningText');
  if (!warningBox) return;

  if (provider === 'ollama' && model) {
    const listEl = $('modelList');
    const available = listEl ? Array.from(listEl.options).map(o => o.value) : [];
    const isAvailable = available.includes(model) || available.includes(`ollama/${model}`) || available.some(m => m.includes(model));
    if (!isAvailable && available.length > 0) {
      warningBox.classList.remove('hidden');
      if (warningText) {
        warningText.innerHTML = `Model <strong>${escHtml(model)}</strong> not detected in local Ollama library. Download it using <code>ollama pull ${escHtml(model)}</code>.`;
      }
    } else if (available.length === 0) {
      warningBox.classList.remove('hidden');
      if (warningText) {
        warningText.innerHTML = `No local models detected in Ollama. Make sure Ollama desktop service is running and run <code>ollama pull &lt;model&gt;</code>.`;
      }
    } else {
      warningBox.classList.add('hidden');
    }
  } else {
    warningBox.classList.add('hidden');
  }
}

els.llmProvider.addEventListener('change', async () => {
  await populateModels(els.llmProvider.value);
  syncActiveApiKey();
  saveLlmSettings();
});
els.llmModel.addEventListener('change', () => {
  saveLlmSettings();
  checkOllamaModelWarning();
});
els.llmModel.addEventListener('input', () => {
  saveLlmSettings();
  checkOllamaModelWarning();
});

$('sidebarSaveLlmBtn')?.addEventListener('click', async (e) => {
  e.preventDefault();
  saveLlmSettings();
  const provider = els.llmProvider ? els.llmProvider.value : '';
  const model = els.llmModel ? els.llmModel.value.trim() : '';
  const apiKey = getSavedKey(provider);

  const statusEl = document.getElementById('sidebarApiKeyStatus');
  if (statusEl) {
    statusEl.innerHTML = `<i data-lucide="loader" class="animate-spin" style="width: 14px; height: 14px; color: var(--amber);"></i> <span style="color: var(--amber);">Validating Model...</span>`;
    if (window.lucide) lucide.createIcons({ attrs: { class: 'icon-svg' } });
  }

  const fd = new FormData();
  fd.append('provider', provider);
  fd.append('model', model);
  fd.append('api_key', apiKey);

  try {
    const res = await fetch('/api/validate-key', { method: 'POST', body: fd });
    const data = await res.json();

    if (res.ok && data.valid) {
      syncActiveApiKey();
      if (data.offline_mode) {
        toast(`Model Saved (Statistical Intelligence Engine): ${provider.toUpperCase()}`, 'info');
      } else {
        toast(`Model Verified & Saved: ${provider.toUpperCase()} / ${model || 'default'}`, 'success');
      }
    } else {
      const errMsg = data.message || 'Model validation failed';
      toast(`Validation Notice: ${errMsg}`, 'warning');
      if (statusEl) {
        statusEl.innerHTML = `<i data-lucide="alert-circle" style="width: 14px; height: 14px; color: var(--amber);"></i> <span style="color: var(--amber); text-overflow: ellipsis; overflow: hidden; white-space: nowrap; max-width: 160px;">Validation Warning</span>`;
        if (window.lucide) lucide.createIcons({ attrs: { class: 'icon-svg' } });
      }
    }
  } catch (err) {
    syncActiveApiKey();
    toast(`Model Saved: ${provider.toUpperCase()} / ${model || 'default'}`, 'success');
  }
});

$('sidebarAddProviderBtn')?.addEventListener('click', (e) => {
  e.preventDefault();
  const settingsModal = $('settingsModal');
  if (settingsModal) {
    settingsModal.classList.remove('hidden');
    const llmTab = document.querySelector('.settings-tab[data-tab="llm"]');
    if (llmTab) llmTab.click();
  }
});


// ────────────────────────────────────────────────────────────────────────────
// Sidebar collapse
// ────────────────────────────────────────────────────────────────────────────
els.sidebarToggle.addEventListener('click', () => {
  const collapsed = els.sidebar.classList.toggle('collapsed');
  els.sidebarToggle.innerHTML = collapsed 
    ? '<i data-lucide="chevron-right" style="width: 16px; height: 16px;"></i>'
    : '<i data-lucide="chevron-left" style="width: 16px; height: 16px;"></i>';
  if (window.lucide) lucide.createIcons();
});
els.mobileSidebarBtn.addEventListener('click', () => {
  els.sidebar.classList.toggle('mobile-open');
});

// ────────────────────────────────────────────────────────────────────────────
// Test LLM Connection
// ────────────────────────────────────────────────────────────────────────────
els.testConnectionBtn.addEventListener('click', async () => {
  const provider = els.llmProvider.value;
  const model    = els.llmModel.value;
  const apiKey   = els.apiKey.value.trim();

  els.connectionStatus.className = 'connection-status loading';
  els.connectionStatus.textContent = 'Testing…';

  const fd = new FormData();
  fd.append('provider', provider);
  fd.append('model', model);
  fd.append('api_key', apiKey);

  try {
    const res = await fetch('/api/validate-key', { method: 'POST', body: fd });
    if (res.ok) {
      els.connectionStatus.className = 'connection-status ok';
      els.connectionStatus.textContent = '✓ Connection successful';
      toast('LLM connection verified!', 'success');
    } else {
      const data = await res.json().catch(() => ({}));
      els.connectionStatus.className = 'connection-status error';
      els.connectionStatus.textContent = '✗ ' + (data.detail || 'Connection failed');
    }
  } catch (e) {
    els.connectionStatus.className = 'connection-status error';
    els.connectionStatus.textContent = '✗ Network error';
  }
});

// ────────────────────────────────────────────────────────────────────────────
// Projects sidebar & Local Storage Tracking
// ────────────────────────────────────────────────────────────────────────────
function getMyProjects() {
  try {
    return JSON.parse(localStorage.getItem('owned_projects') || '[]');
  } catch {
    return [];
  }
}

function addMyProject(id) {
  const projects = getMyProjects();
  if (!projects.includes(id)) {
    projects.push(id);
    localStorage.setItem('owned_projects', JSON.stringify(projects));
  }
}

function removeMyProject(id) {
  let projects = getMyProjects();
  projects = projects.filter(p => p !== id);
  localStorage.setItem('owned_projects', JSON.stringify(projects));
}

async function loadProjects() {
  try {
    const res = await fetch('/api/projects');
    const allProjects = await res.json();
    const myProjectIds = getMyProjects();
    state.projects = allProjects.filter(p => myProjectIds.includes(p.id));
    renderProjectsList();
  } catch {
    // Server not ready yet, retry
    setTimeout(loadProjects, 2000);
  }
}

function formatBytes(bytes) {
  if (!bytes) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function renderProjectsList() {
  // 1. Render sidebar list
  const list = els.projectsList;
  if (list) {
    if (!state.projects.length) {
      list.innerHTML = '<div class="projects-empty">No projects yet.<br>Upload a CSV to begin.</div>';
    } else {
      list.innerHTML = '';
      state.projects.forEach(p => {
        const item = document.createElement('div');
        item.className = `project-item ${state.activeProject?.id === p.id ? 'active' : ''}`;
        item.dataset.id = p.id;
        item.innerHTML = `
          <div class="project-dot ${p.status}"></div>
          <div class="project-name" title="${p.name}">${p.name}</div>
          <button class="project-del" title="Delete project" data-id="${p.id}">✕</button>
        `;
        item.addEventListener('click', e => {
          if (e.target.classList.contains('project-del')) return;
          switchToProject(p);
        });
        item.querySelector('.project-del').addEventListener('click', e => {
          e.stopPropagation();
          deleteProject(p.id);
        });
        list.appendChild(item);
      });
    }
  }

  // 2. Render dashboard projects section
  const dbGrid = els.dashboardProjectsGrid;
  const dbCount = els.dashboardProjectsCount;
  
  if (dbGrid && dbCount) {
    dbCount.textContent = `(${state.projects.length})`;
    
    if (!state.projects.length) {
      dbGrid.innerHTML = `
        <div class="projects-empty-card">
          <div class="empty-card-icon"><i data-lucide="folder-open" style="width: 48px; height: 48px; color: var(--violet-light);"></i></div>
          <div class="empty-card-title">No projects yet</div>
          <div class="empty-card-desc">Upload a CSV dataset above to start your first agentic analysis.</div>
        </div>
      `;
    } else {
      dbGrid.innerHTML = '';
      state.projects.forEach(p => {
        const card = document.createElement('div');
        card.className = `dashboard-project-card ${state.activeProject?.id === p.id ? 'active' : ''}`;
        card.dataset.id = p.id;

        const d = p.created_at ? new Date(p.created_at) : new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const formattedDate = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;

        const sizeStr = formatBytes(p.size);
        
        card.innerHTML = `
          <div class="db-project-card-header">
            <span class="db-project-date">${formattedDate}</span>
            <span class="db-project-status-badge ${p.status}">${p.status}</span>
          </div>
          <div class="db-project-preview-wrap">
            <img src="${p.thumbnail || DEFAULT_THUMBNAIL_SVG}" class="db-project-preview-img" alt="Project Preview" onerror="this.onerror=null; this.src=DEFAULT_THUMBNAIL_SVG;" />
            <div class="db-project-preview-overlay">
              <div class="db-project-folder-icon ${p.status}">
                <svg viewBox="0 0 24 24" class="folder-svg" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                </svg>
              </div>
            </div>
          </div>
          <h3 class="db-project-card-title" title="${p.name}">${p.name}</h3>
          <div class="db-project-card-footer">
            <span>SIZE: ${sizeStr}</span>
            <span class="db-project-filename" title="${p.filename || 'dataset.csv'}">${p.filename || 'dataset.csv'}</span>
          </div>
          <button class="db-project-btn-del" title="Delete project">✕</button>
        `;

        card.addEventListener('click', e => {
          if (e.target.classList.contains('db-project-btn-del')) return;
          switchToProject(p);
        });

        card.querySelector('.db-project-btn-del').addEventListener('click', e => {
          e.stopPropagation();
          deleteProject(p.id);
        });

        dbGrid.appendChild(card);
      });
    }
  }
}

async function refreshPreviewData(sessionId) {
  try {
    const res = await fetch(`/api/projects/${sessionId}/preview`);
    if (res.ok) {
      const data = await res.json();
      state.columns = data.columns || [];
      state.colTypes = data.col_types || {};
      state.totalDatasetRows = data.rows_count || 0;
      state.totalDatasetCols = data.cols_count || (data.columns ? data.columns.length : 0);
      if (data.numeric_count !== undefined) state.totalNumericCount = data.numeric_count;
      if (data.cat_count !== undefined) state.totalCatCount = data.cat_count;
      renderPreview(data.preview || []);
      if (els.chatPreviewDims) {
        els.chatPreviewDims.textContent = `(${data.rows_count?.toLocaleString() || 0} rows × ${data.cols_count || 0} columns)`;
      }
    }
  } catch (e) {
    console.error('Failed to load dynamic preview:', e);
  }
}

async function updateSidebarProjectActionsVisibility(sec) {
  const isProjectCompleted = state.activeProject && state.activeProject.status === 'completed';
  if (els.sidebarProjectActions) {
    if (isProjectCompleted) {
      els.sidebarProjectActions.classList.remove('hidden');
      
      // Check which integrations are enabled or configured
      try {
        const res = await fetch('/api/config');
        if (res.ok) {
          const isValidHttpUrl = (u) => typeof u === 'string' && (u.trim().startsWith('http://') || u.trim().startsWith('https://')) && u.trim().length > 10;

          const slackEnabled = (cfg.AUTOMATION_SLACK_ENABLED !== false) && isValidHttpUrl(cfg.SLACK_WEBHOOK_URL);
          const discordEnabled = (cfg.AUTOMATION_DISCORD_ENABLED !== false) && (
            isValidHttpUrl(cfg.DISCORD_WEBHOOK_URL) || 
            (cfg.DISCORD_SEPARATE_CHANNELS && [cfg.DISCORD_INSIGHTS_URL, cfg.DISCORD_VISUALIZATION_URL, cfg.DISCORD_CLEANING_URL, cfg.DISCORD_RELATIONS_URL].some(isValidHttpUrl))
          );
          const emailEnabled = Array.isArray(cfg.SMTP_ACCOUNTS) && cfg.SMTP_ACCOUNTS.length > 0;
          
          const pdfEnabled      = localStorage.getItem('feat_export_pdf') !== 'false';
          const pptxEnabled     = localStorage.getItem('feat_export_pptx') !== 'false';
          const notebookEnabled = localStorage.getItem('feat_export_notebook') !== 'false';
          const rerunEnabled    = localStorage.getItem('feat_rerun') !== 'false';
          const discordFeat     = localStorage.getItem('feat_share_discord') !== 'false';
          const csvEnabled      = localStorage.getItem('feat_download_csv') !== 'false';

          document.getElementById('sidebarExportPdfBtn')?.classList.toggle('hidden', !pdfEnabled);
          document.getElementById('sidebarExportPptxBtn')?.classList.toggle('hidden', !pptxEnabled);
          document.getElementById('sidebarExportNotebookBtn')?.classList.toggle('hidden', !notebookEnabled);
          document.getElementById('sidebarDownloadCsvBtn')?.classList.toggle('hidden', !csvEnabled);
          document.getElementById('sidebarReRunBtn')?.classList.toggle('hidden', !rerunEnabled);

          document.getElementById('sidebarShareSlackBtn')?.classList.toggle('hidden', !slackEnabled);
          document.getElementById('shareSlackBtn')?.classList.toggle('hidden', !slackEnabled);

          document.getElementById('sidebarShareDiscordBtn')?.classList.toggle('hidden', (!discordEnabled || !discordFeat));
          document.getElementById('shareDiscordBtn')?.classList.toggle('hidden', (!discordEnabled || !discordFeat));

          document.getElementById('sidebarEmailReportBtn')?.classList.toggle('hidden', !emailEnabled);
          document.getElementById('emailReportBtn')?.classList.toggle('hidden', !emailEnabled);
        }
      } catch (err) {
        console.warn('Failed to load integration states for project actions:', err);
      }
    } else {
      els.sidebarProjectActions.classList.add('hidden');
      document.getElementById('sidebarShareSlackBtn')?.classList.add('hidden');
      document.getElementById('sidebarShareDiscordBtn')?.classList.add('hidden');
      document.getElementById('sidebarEmailReportBtn')?.classList.add('hidden');
    }
  }
}

let preChatSidebarCollapsed = false;

function switchSection(sec) {
  localStorage.setItem('crewlyze_active_section', sec);
  const resultsScreen = document.getElementById('resultsScreen');
  if (sec === 'chat') {
    els.btnSectionChat.classList.add('active');
    els.btnSectionAgentic.classList.remove('active');
    els.areaChat.classList.remove('hidden');
    els.areaAgentic.classList.add('hidden');
    
    els.btnSectionChat.style.background = 'var(--violet)';
    els.btnSectionChat.style.color = '#fff';
    els.btnSectionAgentic.style.background = 'transparent';
    els.btnSectionAgentic.style.color = 'var(--text-secondary)';

    if (resultsScreen) resultsScreen.classList.add('ai-chat-mode');
    
    // Auto-collapse sidebar for full screen chat view
    preChatSidebarCollapsed = els.sidebar.classList.contains('collapsed');
    if (!preChatSidebarCollapsed) {
      els.sidebar.classList.add('collapsed');
      if (els.sidebarToggle) els.sidebarToggle.textContent = '›';
    }

    const pId = state.activeProject?.id || state.uploadedSession;
    if (pId) {
      loadChatHistoryFromBackend(pId);
    }
  } else {
    els.btnSectionChat.classList.remove('active');
    els.btnSectionAgentic.classList.add('active');
    els.areaChat.classList.add('hidden');
    els.areaAgentic.classList.remove('hidden');
    
    els.btnSectionAgentic.style.background = 'var(--violet)';
    els.btnSectionAgentic.style.color = '#fff';
    els.btnSectionChat.style.background = 'transparent';
    els.btnSectionChat.style.color = 'var(--text-secondary)';

    if (resultsScreen) resultsScreen.classList.remove('ai-chat-mode');
    
    // Restore sidebar state when exiting chat mode
    if (preChatSidebarCollapsed === false && els.sidebar.classList.contains('collapsed')) {
      els.sidebar.classList.remove('collapsed');
      if (els.sidebarToggle) els.sidebarToggle.textContent = '‹';
    }
  }
  // Resize Plotly charts when switching to agentic area
  if (sec === 'agentic') {
    setTimeout(() => Plotly.Plots?.resize?.(), 100);
  }
  updateSidebarProjectActionsVisibility(sec);

  if (window.lucide) {
    lucide.createIcons({ attrs: { class: 'icon-svg' } });
  }
}

async function switchToProject(p) {
  state.activeProject = p;
  if (p) {
    if (p.rows_count) state.totalDatasetRows = p.rows_count;
    if (p.cols_count) state.totalDatasetCols = p.cols_count;
    if (p.numeric_count !== undefined) state.totalNumericCount = p.numeric_count;
    if (p.cat_count !== undefined) state.totalCatCount = p.cat_count;
  }
  localStorage.setItem('crewlyze_active_project_id', p.id);
  renderProjectsList();
  setBreadcrumb(p.name);
  setStatus('● Loading…', 'running');
  updateSidebarProjectActionsVisibility();

  // Safely load saved chat history without blocking project loading
  try {
    if (typeof loadChatHistoryFromBackend === 'function') {
      await loadChatHistoryFromBackend(p.id);
    }
  } catch (err) {
    console.error('Non-blocking chat history load error:', err);
  }

  try {
    if (p.status === 'completed') {
      if (els.agenticPlaceholder) els.agenticPlaceholder.classList.add('hidden');
      if (els.agenticTabsBar) els.agenticTabsBar.classList.remove('hidden');
      if (els.agenticTabPanels) els.agenticTabPanels.classList.remove('hidden');
      await loadResults(p.id);
      goToWorkspaceHub();
    } else if (p.status === 'running') {
      if (els.agenticPlaceholder) els.agenticPlaceholder.classList.add('hidden');
      if (els.agenticTabsBar) els.agenticTabsBar.classList.remove('hidden');
      if (els.agenticTabPanels) els.agenticTabPanels.classList.remove('hidden');
      showScreen('running');
      els.runningTitle.textContent = `Analysing "${p.name}"…`;
      setStatus('● Running', 'running');
      startSSEStream(p.id);
    } else {
      // Idle state
      if (els.agenticPlaceholder) els.agenticPlaceholder.classList.remove('hidden');
      if (els.agenticTabsBar) els.agenticTabsBar.classList.add('hidden');
      if (els.agenticTabPanels) els.agenticTabPanels.classList.add('hidden');

      state.results = null;
      await refreshPreviewData(p.id);
      setupExport(p.id);
      resetChat();
      goToWorkspaceHub();
      showScreen('results');
      setStatus('● Idle', 'idle');
    }
  } catch (err) {
    console.error('Error opening project:', err);
    toast('Error opening project: ' + err.message, 'error');
    setStatus('● Idle', 'idle');
  }
}

async function deleteProject(id) {
  const confirmed = await customConfirm('Delete this project and all its data? This action cannot be undone.', 'Delete Project');
  if (!confirmed) return;
  delete state.resultsCache[id];
  await fetch(`/api/projects/${id}`, { method: 'DELETE' });
  removeMyProject(id);
  if (state.activeProject?.id === id) {
    state.activeProject = null;
    showScreen('landing');
    setStatus('● Idle', 'idle');
  }
  loadProjects();
  toast('Project deleted.', 'info');
}

// ────────────────────────────────────────────────────────────────────────────
// Wizard Setup & Navigation
// ────────────────────────────────────────────────────────────────────────────
function resetWizardState() {
  state.newProjectName = '';
  if (els.wizardProjectName) {
    const d = new Date();
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    els.wizardProjectName.value = `Analysis - ${d.getDate()} ${months[d.getMonth()]}`;
  }
  const s1 = $('modalStep1');
  const s2 = $('modalStep2');
  if (s1) {
    s1.style.display = 'flex';
    s1.classList.add('active');
  }
  if (s2) {
    s2.style.display = 'none';
    s2.classList.remove('active');
  }
  if (els.uploadedFileMeta) els.uploadedFileMeta.classList.add('hidden');
  if (els.uploadedFileActions) els.uploadedFileActions.classList.add('hidden');
}

// Import Project ZIP flow
const importProjectModal = $('importProjectModal');
if (els.importProjectCard && importProjectModal) {
  els.importProjectCard.addEventListener('click', () => {
    importProjectModal.classList.remove('hidden');
  });
}
const closeImportModal = $('closeImportModal');
if (closeImportModal && importProjectModal) {
  closeImportModal.addEventListener('click', () => {
    importProjectModal.classList.add('hidden');
  });
}
if (importProjectModal) {
  importProjectModal.addEventListener('click', (e) => {
    if (e.target === importProjectModal) importProjectModal.classList.add('hidden');
  });
}
const importZipZone = $('importZipZone');
if (importZipZone && els.importZipFileInput) {
  importZipZone.addEventListener('click', () => {
    els.importZipFileInput.click();
  });
  ['dragover','dragleave','drop'].forEach(evt => {
    importZipZone.addEventListener(evt, e => {
      e.preventDefault();
      if (evt === 'dragover') importZipZone.classList.add('drag-over');
      else {
        importZipZone.classList.remove('drag-over');
        if (evt === 'drop' && e.dataTransfer.files[0]) {
          const zipFile = e.dataTransfer.files[0];
          if (!zipFile.name.endsWith('.zip')) {
            toast('Only ZIP files are supported.', 'error');
            return;
          }
          // Set file field programmatically
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(zipFile);
          els.importZipFileInput.files = dataTransfer.files;
          els.importZipFileInput.dispatchEvent(new Event('change'));
        }
      }
    });
  });
}

if (els.importZipFileInput) {
  
  els.importZipFileInput.addEventListener('change', async () => {
    const file = els.importZipFileInput.files[0];
    if (!file) return;
    if (!file.name.endsWith('.zip')) {
      toast('Only ZIP files are supported.', 'error');
      return;
    }
    
    setStatus('● Importing…', 'running');
    const fd = new FormData();
    fd.append('file', file);
    
    try {
      const res = await fetch('/api/projects/import-zip', { method: 'POST', body: fd });
      if (!res.ok) throw new Error((await res.json()).detail || 'Import failed');
      const data = await res.json();
      toast(`Project imported successfully: ${data.name}`, 'success');
      addMyProject(data.id);
      if (importProjectModal) importProjectModal.classList.add('hidden');
      
      // Reset input
      els.importZipFileInput.value = '';
      
      // Reload projects and open the imported project
      await loadProjects();
      const importedProj = state.projects.find(p => p.id === data.id);
      if (importedProj) {
        switchToProject(importedProj);
      } else {
        goToDashboardHome();
      }
    } catch (e) {
      toast('Import failed: ' + e.message, 'error');
      setStatus('● Idle', 'idle');
      els.importZipFileInput.value = '';
    }
  });
}

// Wire wizard events inside newProjectModal
const newProjectModal = $('newProjectModal');
if (els.startWizardCard && newProjectModal) {
  els.startWizardCard.addEventListener('click', () => {
    newProjectModal.classList.remove('hidden');
    resetWizardState();
    if (els.wizardProjectName) {
      setTimeout(() => els.wizardProjectName.focus(), 150);
    }
  });
}

const closeNewProjectModal = $('closeNewProjectModal');
if (closeNewProjectModal && newProjectModal) {
  closeNewProjectModal.addEventListener('click', () => {
    newProjectModal.classList.add('hidden');
  });
}
if (newProjectModal) {
  newProjectModal.addEventListener('click', (e) => {
    if (e.target === newProjectModal) newProjectModal.classList.add('hidden');
  });
}

if (els.wizardNextBtn) {
  els.wizardNextBtn.addEventListener('click', () => {
    const name = els.wizardProjectName.value.trim();
    if (!name) {
      toast('Please enter a project name.', 'warning');
      els.wizardProjectName.focus();
      return;
    }
    state.newProjectName = name;
    state.newProjectReportTitle = els.wizardReportTitle ? els.wizardReportTitle.value.trim() : '';
    state.newProjectGoal = els.wizardProjectGoal ? els.wizardProjectGoal.value.trim() : '';
    
    if (els.wizardUploadTitle) {
      els.wizardUploadTitle.innerHTML = `Upload CSV for <strong>${escHtml(name)}</strong>`;
    }
    if (els.reportTitle) {
      els.reportTitle.value = state.newProjectReportTitle || `${name} Executive Analysis`;
    }
    
    const s1 = $('modalStep1');
    const s2 = $('modalStep2');
    if (s1) {
      s1.style.display = 'none';
      s1.classList.remove('active');
    }
    if (s2) {
      s2.style.display = 'flex';
      s2.classList.add('active');
    }
  });
}

if (els.wizardBackBtn) {
  els.wizardBackBtn.addEventListener('click', () => {
    const s1 = $('modalStep1');
    const s2 = $('modalStep2');
    if (s1) {
      s1.style.display = 'flex';
      s1.classList.add('active');
    }
    if (s2) {
      s2.style.display = 'none';
      s2.classList.remove('active');
    }
  });
}

function goToDashboardHome() {
  localStorage.removeItem('crewlyze_active_project_id');
  localStorage.removeItem('crewlyze_active_section');
  resetWizardState();
  showScreen('landing');
  state.uploadedFile = null;
  state.uploadedSession = null;
  state.activeProject = null;
  if (els.fileInput) els.fileInput.value = '';
  setBreadcrumb('New Project');
  renderProjectsList();
}

window.goToDashboardHome = goToDashboardHome;

if (els.sidebarLogo) {
  els.sidebarLogo.addEventListener('click', () => {
    goToDashboardHome();
  });
}

if (els.newProjectBtn) {
  els.newProjectBtn.addEventListener('click', () => {
    goToDashboardHome();
  });
}

function goToWorkspaceHub() {
  const p = state.activeProject;
  if (!p) return;
  localStorage.setItem('crewlyze_active_section', 'hub');
  
  // Hide sections switcher
  if (els.btnSectionChat && els.btnSectionChat.parentNode) {
    els.btnSectionChat.parentNode.classList.add('hidden');
  }
  
  // Show areaHub, hide areaChat and areaAgentic
  if (els.areaHub) els.areaHub.classList.remove('hidden');
  if (els.areaChat) els.areaChat.classList.add('hidden');
  if (els.areaAgentic) els.areaAgentic.classList.add('hidden');
  
  if (els.resultsScreen) els.resultsScreen.classList.remove('ai-chat-mode');
  
  // Restore sidebar state when exiting chat mode
  if (preChatSidebarCollapsed === false && els.sidebar.classList.contains('collapsed')) {
    els.sidebar.classList.remove('collapsed');
    if (els.sidebarToggle) els.sidebarToggle.textContent = '‹';
  }
  
  setBreadcrumb(p.name);
}
window.goToWorkspaceHub = goToWorkspaceHub;

function setBreadcrumb(name, activeSection = '') {
  if (!activeSection) {
    els.breadcrumb.innerHTML = `
      <span class="breadcrumb-item" onclick="goToDashboardHome()" style="cursor:pointer">Dashboard</span>
      <span class="breadcrumb-sep">›</span>
      <span class="breadcrumb-item active">${escHtml(name)}</span>
    `;
  } else {
    els.breadcrumb.innerHTML = `
      <span class="breadcrumb-item" onclick="goToDashboardHome()" style="cursor:pointer">Dashboard</span>
      <span class="breadcrumb-sep">›</span>
      <span class="breadcrumb-item" onclick="goToWorkspaceHub()" style="cursor:pointer">${escHtml(name)}</span>
      <span class="breadcrumb-sep">›</span>
      <span class="breadcrumb-item active">${escHtml(activeSection)}</span>
    `;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// File Upload
// ────────────────────────────────────────────────────────────────────────────
['dragover','dragleave','drop'].forEach(evt => {
  els.uploadZone.addEventListener(evt, e => {
    e.preventDefault();
    if (evt === 'dragover') els.uploadZone.classList.add('drag-over');
    else {
      els.uploadZone.classList.remove('drag-over');
      if (evt === 'drop' && e.dataTransfer.files[0]) handleFileSelected(e.dataTransfer.files[0]);
    }
  });
});
els.uploadZone.addEventListener('click', () => els.fileInput.click());
els.fileInput.addEventListener('change', () => {
  if (els.fileInput.files[0]) handleFileSelected(els.fileInput.files[0]);
});

async function handleFileSelected(file) {
  if (!file.name.endsWith('.csv')) { toast('Only CSV files are supported.', 'error'); return; }
  state.uploadedFile = file;

  // Create project immediately via projects endpoint
  const fd = new FormData();
  fd.append('name', state.newProjectName || file.name.replace(/\.csv$/i, ''));
  fd.append('report_title', state.newProjectReportTitle || '');
  fd.append('goal', state.newProjectGoal || '');
  fd.append('file', file);

  try {
    const res  = await fetch('/api/projects', { method: 'POST', body: fd });
    const data = await res.json();
    state.uploadedSession = data.id;
    state.totalDatasetRows = data.rows_count || 0;
    state.totalDatasetCols = data.cols_count || 0;
    state.totalNumericCount = data.numeric_count || 0;
    state.totalCatCount = data.cat_count || 0;

    // Load preview and schema immediately for accurate modal metrics
    try {
      const prevRes = await fetch(`/api/projects/${data.id}/preview`);
      if (prevRes.ok) {
        const prevData = await prevRes.json();
        state.columns = prevData.columns || [];
        state.colTypes = prevData.col_types || {};
        state.rawPreviewRows = prevData.preview || [];
      }
    } catch (_) {}

    const dimStr = data.rows_count ? ` (${data.rows_count.toLocaleString()} rows × ${data.cols_count} cols)` : '';
    els.uploadedFileMeta.textContent = `✓ ${file.name} — ${(file.size / 1024).toFixed(1)} KB${dimStr} uploaded`;
    els.uploadedFileMeta.classList.remove('hidden');
    els.uploadedFileActions.classList.remove('hidden');
    toast(`Project created: ${state.newProjectName || data.name}`, 'success');
    addMyProject(data.id);
    
    // Do NOT auto-enter project here. Wait for user to click "Create Project" button.
  } catch (e) {
    toast('Project creation failed: ' + e.message, 'error');
  }
}

// ────────────────────────────────────────────────────────────────────────────
// API Warning and Validation
// ────────────────────────────────────────────────────────────────────────────
function checkApiKeySet() {
  const provider = els.llmProvider.value;
  const apiKey = els.apiKey.value.trim();
  if (provider !== 'ollama' && !apiKey) {
    const providerNames = {
      nvidia: 'NVIDIA NIM',
      groq: 'Groq',
      openai: 'OpenAI',
      anthropic: 'Anthropic',
      gemini: 'Google Gemini',
      mistral: 'Mistral',
      huggingface: 'HuggingFace',
    };
    els.warningProviderName.textContent = providerNames[provider] || provider.toUpperCase();
    els.apiWarningModal.classList.remove('hidden');
    return false;
  }
  return true;
}

// API Warning Modal Event Listeners
if (els.closeApiWarningBtn) {
  els.closeApiWarningBtn.addEventListener('click', () => {
    els.apiWarningModal.classList.add('hidden');
  });
}
if (els.apiWarningModal) {
  els.apiWarningModal.addEventListener('click', e => {
    if (e.target === els.apiWarningModal) els.apiWarningModal.classList.add('hidden');
  });
}
if (els.guideToApiBtn) {
  els.guideToApiBtn.addEventListener('click', () => {
    els.apiWarningModal.classList.add('hidden');
    els.configModal.classList.add('hidden');
    
    // Open Settings Modal
    populateSettingsModal();
    els.settingsModal.classList.remove('hidden');
    
    // Find the input element for the active provider
    const provider = els.llmProvider.value;
    let targetInput = null;
    if (provider === 'nvidia') targetInput = els.keyNvidia;
    else if (provider === 'groq') targetInput = els.keyGroq;
    else if (provider === 'openai') targetInput = els.keyOpenai;
    else if (provider === 'anthropic') targetInput = els.keyAnthropic;
    else if (provider === 'gemini') targetInput = els.keyGemini;
    else if (provider === 'mistral') targetInput = els.keyMistral;
    else if (provider === 'huggingface') targetInput = els.keyHuggingface;
    else if (provider === 'ollama') targetInput = els.urlOllama;

    if (targetInput) {
      targetInput.classList.add('highlight-glowing');
      targetInput.focus();
      
      const removeHighlight = () => {
        targetInput.classList.remove('highlight-glowing');
        targetInput.removeEventListener('input', removeHighlight);
      };
      targetInput.addEventListener('input', removeHighlight);
    }
  });
}

els.startAnalysisBtn.addEventListener('click', async () => {
  if (!state.uploadedSession) { toast('No file uploaded yet.', 'warning'); return; }
  
  const modal = $('newProjectModal');
  if (modal) modal.classList.add('hidden');
  
  resetWizardState();
  await loadProjects();
  const newProj = state.projects.find(p => p.id === state.uploadedSession);
  if (newProj) {
    switchToProject(newProj);
  }
});

// ────────────────────────────────────────────────────────────────────────────
// Config Modal
// ────────────────────────────────────────────────────────────────────────────
function renderConfigDatasetBanner() {
  const bannerEl = $('configDatasetBanner');
  if (!bannerEl) return;

  const results = state.results || {};
  const activeProj = state.activeProject || {};
  let rowsCount = state.totalDatasetRows || activeProj.rows_count || results.rows_count || (state.rawPreviewRows ? state.rawPreviewRows.length : 0);
  let colsCount = state.totalDatasetCols || activeProj.cols_count || results.cols_count || (state.columns ? state.columns.length : 0);
  let numCount = (state.totalNumericCount !== undefined && state.totalNumericCount !== null)
    ? state.totalNumericCount
    : (activeProj.numeric_count !== undefined ? activeProj.numeric_count : (results.numeric_count || 0));
  let catCount = (state.totalCatCount !== undefined && state.totalCatCount !== null)
    ? state.totalCatCount
    : (activeProj.cat_count !== undefined ? activeProj.cat_count : (results.cat_count || 0));

  if (!numCount && !catCount && state.colTypes && Object.keys(state.colTypes).length > 0) {
    const numCols = Object.values(state.colTypes).filter(t => /int|float|double|number|decimal/i.test(t)).length;
    numCount = numCols;
    catCount = Math.max(0, colsCount - numCols);
  }
  if (!catCount && colsCount >= numCount) {
    catCount = colsCount - numCount;
  }

  if (!rowsCount && !colsCount && (!state.columns || state.columns.length === 0)) {
    bannerEl.style.display = 'none';
    return;
  }
  bannerEl.style.display = 'flex';

  let missingAlertHtml = '';
  let missingCount = 0;
  let totalCells = 0;

  const fullPreview = state.fullPreviewRows || state.rawPreviewRows || [];
  if (fullPreview.length > 0 && state.columns && state.columns.length > 0) {
    totalCells = fullPreview.length * state.columns.length;
    state.columns.forEach(col => {
      fullPreview.forEach(row => {
        const val = row[col];
        if (val === null || val === undefined || val === '' || String(val).trim().toLowerCase() === 'nan' || String(val).trim().toLowerCase() === 'null') {
          missingCount++;
        }
      });
    });
  } else if (state.rawPreviewRows && state.rawPreviewRows.length > 0 && state.columns && state.columns.length > 0) {
    totalCells = state.rawPreviewRows.length * state.columns.length;
    state.columns.forEach(col => {
      state.rawPreviewRows.forEach(row => {
        const val = row[col];
        if (val === null || val === undefined || val === '' || String(val).trim().toLowerCase() === 'nan' || String(val).trim().toLowerCase() === 'null') {
          missingCount++;
        }
      });
    });
  }

  const missingPct = totalCells > 0 ? ((missingCount / totalCells) * 100).toFixed(1) : 0;

  if (missingCount > 0) {
    missingAlertHtml = `
      <div class="data-quality-alert warning">
        <i data-lucide="alert-triangle" style="width: 16px; height: 16px; color: #f59e0b;"></i>
        <span><strong>Data Quality Notice:</strong> Detected ${missingCount.toLocaleString()} missing/null entries (${missingPct}% missing). <em>Data Cleaning Agent is recommended.</em></span>
      </div>
    `;
  } else {
    missingAlertHtml = `
      <div class="data-quality-alert success">
        <i data-lucide="check-circle-2" style="width: 16px; height: 16px; color: #10b981;"></i>
        <span><strong>Data Quality Verified:</strong> Verified ${rowsCount.toLocaleString()} records across all ${colsCount} columns (${numCount} numeric, ${catCount} categorical). Full dataset ready for multi-agent reasoning.</span>
      </div>
    `;
  }

  bannerEl.innerHTML = `
    <div class="dataset-stats-summary-row">
      <div class="dataset-stat-chip" style="--accent: var(--violet);">
        <span class="chip-val">${rowsCount.toLocaleString()}</span>
        <span class="chip-lbl">Total Records</span>
      </div>
      <div class="dataset-stat-chip" style="--accent: var(--cyan);">
        <span class="chip-val">${colsCount}</span>
        <span class="chip-lbl">Total Columns</span>
      </div>
      <div class="dataset-stat-chip" style="--accent: var(--emerald);">
        <span class="chip-val">${numCount}</span>
        <span class="chip-lbl">Numeric Fields</span>
      </div>
      <div class="dataset-stat-chip" style="--accent: var(--amber);">
        <span class="chip-val">${catCount}</span>
        <span class="chip-lbl">Categorical Fields</span>
      </div>
    </div>
    ${missingAlertHtml}
  `;

  if (window.lucide) lucide.createIcons({ attrs: { class: 'icon-svg' } });
}

function openConfigModal() {
  const modal = $('configModal') || els.configModal;
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
  const newProjModal = $('newProjectModal');
  if (newProjModal) newProjModal.classList.add('hidden');
  renderConfigDatasetBanner();
  syncTaskCards();
}

function closeConfigModal() {
  const modal = $('configModal') || els.configModal;
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}

document.addEventListener('click', e => {
  if (e.target.closest('#closeConfigModal') || e.target.closest('#cancelConfigBtn')) {
    closeConfigModal();
  } else if (e.target === ($('configModal') || els.configModal)) {
    closeConfigModal();
  }
});
window.toggleConfigCleaningRules = function() {
  const opts = $('cleaningRulesOptions');
  const chev = $('cleaningRulesChevron');
  if (opts) {
    opts.classList.toggle('hidden');
    if (chev) {
      chev.style.transform = opts.classList.contains('hidden') ? 'rotate(0deg)' : 'rotate(180deg)';
    }
  }
};

// ── Task card dependency logic ───────────────────────────────────────────────
function syncTaskCards() {
  const cleanChecked     = els.taskCleaning ? els.taskCleaning.checked : true;
  const relationsChecked = els.taskRelations ? els.taskRelations.checked : true;

  // Relations & Insights require Cleaning
  if (!cleanChecked) {
    if (els.taskRelations) els.taskRelations.checked = false;
    if (els.taskInsights)  els.taskInsights.checked  = false;
  }
  // Viz requires Relations
  if (!relationsChecked && els.taskViz) {
    els.taskViz.checked = false;
  }

  // Update visual state for all 7 agent cards
  [
    [els.taskCleaning,   els.taskCardCleaning,   true],
    [els.taskRelations,  els.taskCardRelations,  cleanChecked],
    [els.taskInsights,   els.taskCardInsights,   cleanChecked],
    [els.taskViz,        els.taskCardViz,        els.taskRelations ? els.taskRelations.checked : true],
    [els.taskPredictive, els.taskCardPredictive, true],
    [els.taskAnomaly,    els.taskCardAnomaly,    true],
    [els.taskTrend,      els.taskCardTrend,      true],
  ].forEach(([chk, card, enabled]) => {
    if (!chk || !card) return;
    card.classList.toggle('checked',  chk.checked);
    card.classList.toggle('disabled', !enabled);
    if (!enabled) chk.checked = false;
  });

  // Calculate active agents count
  const allTasks = [
    els.taskCleaning,
    els.taskRelations,
    els.taskInsights,
    els.taskViz,
    els.taskPredictive,
    els.taskAnomaly,
    els.taskTrend
  ];
  const activeCount = allTasks.filter(t => t && t.checked).length;

  const deepRadio = document.querySelector('input[name="depth"][value="true"]');
  const isDeep = deepRadio ? deepRadio.checked : false;

  const badge = $('activeAgentsBadge');
  if (badge) {
    if (isDeep || activeCount === 7) {
      badge.textContent = `${activeCount} of 7 Active (Deep Analysis)`;
      badge.style.background = 'rgba(168, 85, 247, 0.18)';
      badge.style.color = '#c084fc';
      badge.style.borderColor = 'rgba(168, 85, 247, 0.4)';
    } else {
      badge.textContent = `${activeCount} of 7 Active (Standard Mode)`;
      badge.style.background = 'rgba(255, 37, 42, 0.15)';
      badge.style.color = '#ff5252';
      badge.style.borderColor = 'rgba(255, 37, 42, 0.3)';
    }
  }
}

['taskCleaning','taskRelations','taskInsights','taskViz','taskPredictive','taskAnomaly','taskTrend'].forEach(id => {
  const el = $(id);
  if (!el) return;
  const card = el.closest('.task-card');
  if (card) {
    card.addEventListener('click', (e) => {
      if (card.classList.contains('disabled')) {
        e.preventDefault();
        e.stopPropagation();
      }
    });
  }
  el.addEventListener('change', () => {
    syncTaskCards();
  });
});
syncTaskCards();

// ── Depth selector ───────────────────────────────────────────────────────────
$$('.depth-option').forEach(opt => {
  opt.addEventListener('click', (e) => {
    const radio = opt.querySelector('input[type="radio"]');
    const isDeep = radio?.value === 'true';

    $$('.depth-option').forEach(o => o.classList.remove('active'));
    opt.classList.add('active');
    if (radio) radio.checked = true;

    if (isDeep) {
      // Deep Analysis: enable all 7 specialized agents
      if (els.taskCleaning)   els.taskCleaning.checked = true;
      if (els.taskRelations)  els.taskRelations.checked = true;
      if (els.taskInsights)   els.taskInsights.checked = true;
      if (els.taskViz)        els.taskViz.checked = true;
      if (els.taskPredictive) els.taskPredictive.checked = true;
      if (els.taskAnomaly)    els.taskAnomaly.checked = true;
      if (els.taskTrend)      els.taskTrend.checked = true;
    } else {
      // Standard Analysis: reset to core 4 agents
      if (els.taskCleaning)   els.taskCleaning.checked = true;
      if (els.taskRelations)  els.taskRelations.checked = true;
      if (els.taskInsights)   els.taskInsights.checked = true;
      if (els.taskViz)        els.taskViz.checked = true;
      if (els.taskPredictive) els.taskPredictive.checked = false;
      if (els.taskAnomaly)    els.taskAnomaly.checked = false;
      if (els.taskTrend)      els.taskTrend.checked = false;
    }
    syncTaskCards();
  });
});

// ── Run button ───────────────────────────────────────────────────────────────
els.runAnalysisBtn.addEventListener('click', async () => {
  if (!checkApiKeySet()) return;
  const tasks = [];
  if (els.taskCleaning && els.taskCleaning.checked)     tasks.push('cleaning');
  if (els.taskRelations && els.taskRelations.checked)   tasks.push('relations');
  if (els.taskInsights && els.taskInsights.checked)     tasks.push('insights');
  if (els.taskViz && els.taskViz.checked)              tasks.push('visualization');
  if (els.taskPredictive && els.taskPredictive.checked) tasks.push('predictive');
  if (els.taskAnomaly && els.taskAnomaly.checked)       tasks.push('anomaly');
  if (els.taskTrend && els.taskTrend.checked)           tasks.push('trend');

  if (!tasks.length) { toast('Select at least one task.', 'warning'); return; }

  const deep = $$('.depth-option.active')[0]?.querySelector('input')?.value === 'true';

  const provider = els.llmProvider.value;
  const model    = els.llmModel.value === '__custom__' ? '' : els.llmModel.value;
  const apiKey   = els.apiKey.value.trim();
  const cooldown = parseInt(els.cooldown.value, 10);
  const title    = els.reportTitle.value.trim();

  // 1. Pre-flight Validation
  const origBtnText = els.runAnalysisBtn.innerHTML;
  els.runAnalysisBtn.disabled = true;
  els.runAnalysisBtn.innerHTML = '<span style="animation: pulse 1.2s infinite; display: inline-block;">Validating Model Connection...</span>';

  try {
    const valFd = new FormData();
    valFd.append('provider', provider);
    valFd.append('model', model);
    valFd.append('api_key', apiKey);

    const valRes = await fetch('/api/validate-key', { method: 'POST', body: valFd });
    if (!valRes.ok) {
      const errData = await valRes.json().catch(() => ({}));
      throw new Error(errData.detail || 'Model validation failed. Please check your model name and API key.');
    }
  } catch (err) {
    els.runAnalysisBtn.disabled = false;
    els.runAnalysisBtn.innerHTML = origBtnText;
    toast('Pre-flight validation failed: ' + err.message, 'error');
    return;
  }

  const configGoalInput = $('configProjectGoal');
  const goalVal = configGoalInput ? configGoalInput.value.trim() : (state.newProjectGoal || '');

  // 2. Start Analysis Run
  const fd = new FormData();
  fd.append('session_id',     state.uploadedSession);
  fd.append('provider',       provider);
  fd.append('model',          model);
  fd.append('api_key',        apiKey);
  fd.append('cooldown',       cooldown);
  fd.append('selected_tasks', tasks.join(','));
  fd.append('deep_analysis',  String(deep));
  fd.append('report_title',   title);
  fd.append('goal',           goalVal);

  // Capture the selected tasks so the progress track only shows chosen stages
  state.selectedTasks = tasks.slice();

  closeConfigModal();

  // Reset button state for next time modal is opened
  els.runAnalysisBtn.disabled = false;
  els.runAnalysisBtn.innerHTML = origBtnText;

  // ── Objective guard (req: warn if objective < 50 chars) ──
  const objectiveText = goalVal.trim();
  if (objectiveText.length < 50) {
    openObjectiveWarning(() => proceedWithAnalysis(fd, title));
    return;
  }

  proceedWithAnalysis(fd, title);
});

// Actually kick off the analysis after the objective guard has passed.
async function proceedWithAnalysis(fd, title) {
  try {
    const res = await fetchAnaysisStart(fd);
    if (!res) return;
    const projName = title || state.uploadedFile?.name?.replace(/\.csv$/i, '') || 'New Analysis';
    delete state.resultsCache[state.uploadedSession];
    const existingIdx = state.projects.findIndex(p => p.id === state.uploadedSession);
    if (existingIdx !== -1) {
      state.projects[existingIdx].status = 'running';
      state.projects[existingIdx].name = projName;
      state.activeProject = state.projects[existingIdx];
    } else {
      const newProj = {
        id:     state.uploadedSession,
        name:   projName,
        status: 'running',
      };
      state.activeProject = newProj;
      state.projects.unshift(newProj);
    }
    renderProjectsList();
    setBreadcrumb(projName);

    showScreen('running');
    els.runningTitle.textContent = `Analysing "${projName}"…`;
    setStatus('● Running', 'running');
    startSSEStream(state.uploadedSession);
    addNotification('Analysis Started', `Pipeline triggered for "${projName}"`);
    toast('Analysis started!', 'success');
  } catch (e) {
    toast('Failed to start analysis: ' + e.message, 'error');
  }
}

// Wraps the POST to /api/analyze. Returns the Response on success, false on failure.
async function fetchAnaysisStart(fd) {
  const res = await fetch('/api/analyze', { method: 'POST', body: fd });
  if (!res.ok) throw new Error((await res.json()).detail || 'Start failed');
  return res;
}

// ────────────────────────────────────────────────────────────────────────────
// SSE Live Log Stream
// ────────────────────────────────────────────────────────────────────────────
const STAGE_KEYWORDS = {
  profiling:     ['profil', 'schema', 'inspect', 'dataset matrix', 'statistical'],
  cleaning:      ['cleaning', 'cleaned', 'data clean', 'sanitiz'],
  relations:     ['relation', 'correlation', 'dependency'],
  insights:      ['insight', 'business', 'recommendation', 'pillar', 'strategic'],
  predictive:    ['predictive', 'scikit', 'auto-ml', 'random forest', 'feature importance'],
  anomaly:       ['anomaly', 'outlier', 'risk audit', 'z-score', 'iqr'],
  trend:         ['trend', 'forecast', 'time-series', 'trajectory', 'temporal'],
  visualization: ['visualization', 'seaborn', 'matplotlib', 'png_charts'],
  plotly:        ['plotly', 'interactive chart', 'dashboard builder'],
};

function classifyLine(line) {
  const ll = line.toLowerCase();
  if (ll.includes('[thought]') || ll.startsWith('thought:'))    return 'thought';
  if (ll.includes('[calling tool]') || ll.startsWith('action:'))    return 'action';
  if (ll.includes('[tool response]') || ll.includes('observation:')) return 'response';
  if (ll.includes('[task]') || ll.includes('complete'))      return 'done';
  if (ll.includes('[error]') || ll.includes('error'))         return 'error';
  if (ll.includes('[warning]') || ll.includes('warning'))      return 'warning';
  return '';
}

function appendLog(line) {
  const div = document.createElement('div');
  div.className = `log-line ${classifyLine(line)}`;
  div.textContent = line;
  els.logOutput.appendChild(div);
  els.logOutput.scrollTop = els.logOutput.scrollHeight;
}

function copyLogsToResults() {
  const resultsLog = $('resultsLogOutput');
  if (!resultsLog) return;
  resultsLog.innerHTML = '';
  const logLines = els.logOutput.querySelectorAll('.log-line');
  logLines.forEach(line => {
    resultsLog.appendChild(line.cloneNode(true));
  });
  if (window.lucide) lucide.createIcons();
}

let _stageQueue = [];
let _isProcessingStageQueue = false;

function queueStagePov(stage) {
  if (!_stageQueue.includes(stage)) {
    _stageQueue.push(stage);
  }
  if (!_isProcessingStageQueue) {
    _processStageQueue();
  }
}

async function _processStageQueue() {
  if (_stageQueue.length === 0) {
    _isProcessingStageQueue = false;
    return;
  }
  _isProcessingStageQueue = true;
  const stage = _stageQueue.shift();

  document.querySelectorAll('.stage-item').forEach(el => {
    if (el.getAttribute('data-stage') === stage) {
      el.classList.remove('done');
      el.classList.add('active');
    }
  });

  renderStagePov(stage);

  // Guarantee 10 full seconds of visual display per agent stage
  await new Promise(resolve => setTimeout(resolve, 10000));

  document.querySelectorAll('.stage-item').forEach(el => {
    if (el.getAttribute('data-stage') === stage) {
      el.classList.remove('active');
      el.classList.add('done');
    }
  });

  _processStageQueue();
}

function renderStagePov(stage) {
  if (!els.stagePovPanel) return;

  /* ── shared builder ── */
  const mk = (accentColor, icon, title, desc, bodyHtml) => `
    <div class="pov-header">
      <div class="pov-title">${icon}<span style="color:${accentColor}">${title}</span></div>
      <div class="pov-desc">${desc}</div>
    </div>
    <div class="pov-content pov-fullbody" style="--accent:${accentColor};">${bodyHtml}</div>`;

  if (stage === 'profiling') {
    els.stagePovPanel.innerHTML = mk(
      '#38bdf8',
      '<svg style="width:22px;height:22px;vertical-align:middle;margin-right:10px;" fill="none" stroke="#38bdf8" stroke-width="2" viewBox="0 0 24 24"><path d="M4 4h16v16H4z" opacity=".4"/><path d="M8 8h8M8 12h5M8 16h3"/></svg>',
      'Dataset Matrix Inspector',
      'Profiling schema types, column cardinality, null density, and descriptive statistical distributions across all features...',
      `<div class="pov-profiling-grid">
        <div class="ppg-col">
          <div class="ppg-label" style="color:#38bdf8">SCHEMA PROFILE</div>
          ${['col_a: int64','col_b: float32','col_c: object','col_d: datetime','col_e: bool'].map((r,i)=>`<div class="ppg-row" style="animation-delay:${i*0.18}s">${r}</div>`).join('')}
        </div>
        <div class="ppg-col">
          <div class="ppg-label" style="color:#38bdf8">NULL DENSITY</div>
          ${[92,78,55,100,41].map((v,i)=>`<div class="ppg-bar-wrap" style="animation-delay:${i*0.2}s"><div class="ppg-bar" style="width:${v}%;background:linear-gradient(90deg,#38bdf8,#0ea5e9);"></div><span>${v}%</span></div>`).join('')}
        </div>
        <div class="ppg-col">
          <div class="ppg-label" style="color:#38bdf8">STATISTICS</div>
          ${['mean: 42.3','std: 11.7','min: 0.1','max: 99.9','median: 40.2'].map((r,i)=>`<div class="ppg-stat" style="animation-delay:${i*0.18}s">${r}</div>`).join('')}
        </div>
      </div>`
    );

  } else if (stage === 'cleaning') {
    els.stagePovPanel.innerHTML = mk(
      '#10b981',
      '<svg style="width:22px;height:22px;vertical-align:middle;margin-right:10px;" fill="none" stroke="#10b981" stroke-width="2" viewBox="0 0 24 24"><path d="M9 3H5a2 2 0 00-2 2v4m6-6h10a2 2 0 012 2v4M9 3v18m0 0h10a2 2 0 002-2V9M9 21H5a2 2 0 01-2-2V9m0 0h18"/></svg>',
      'Data Sanitizer Active',
      'Scanning column profiles, auditing data formatting anomalies, and executing Python sanitization code on the full dataset...',
      `<div class="pov-cleaning-full">
        <div class="pcf-laser"></div>
        <div class="pcf-status-bar"><div class="pcf-status-fill"></div><span class="pcf-status-txt">Sanitizing...</span></div>
        <div class="pcf-ops">
          ${['[DTYPE] int64 → coerced','[NULLS] 3.2% → median-filled','[STRIP] whitespace removed','[DEDUP] 14 rows removed','[ENCODE] categoricals mapped','[OUTLIER] IQR clipped'].map((op,i)=>`<div class="pcf-op" style="animation-delay:${i*0.4}s"><span class="pcf-dot"></span>${op}</div>`).join('')}
        </div>
      </div>`
    );

  } else if (stage === 'relations') {
    els.stagePovPanel.innerHTML = mk(
      '#06b6d4',
      '<svg style="width:22px;height:22px;vertical-align:middle;margin-right:10px;" fill="none" stroke="#06b6d4" stroke-width="2" viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>',
      'Correlation Detector Engaged',
      'Computing Pearson/Spearman coefficients, identifying multi-variable dependencies, and mapping full feature relationship graph...',
      `<div class="pov-relations-full">
        <svg class="prf-svg" viewBox="0 0 400 220" xmlns="http://www.w3.org/2000/svg">
          <defs><filter id="nd"><feDropShadow dx="0" dy="0" stdDeviation="4" flood-color="#06b6d4" flood-opacity="0.8"/></filter></defs>
          <line x1="200" y1="110" x2="80" y2="50" stroke="#06b6d4" stroke-width="1.5" opacity="0.5" stroke-dasharray="5 3" class="prf-edge"/>
          <line x1="200" y1="110" x2="80" y2="170" stroke="#22d3ee" stroke-width="1.5" opacity="0.5" stroke-dasharray="5 3" class="prf-edge" style="animation-delay:0.3s"/>
          <line x1="200" y1="110" x2="320" y2="50" stroke="#06b6d4" stroke-width="1.5" opacity="0.5" stroke-dasharray="5 3" class="prf-edge" style="animation-delay:0.6s"/>
          <line x1="200" y1="110" x2="320" y2="170" stroke="#22d3ee" stroke-width="1.5" opacity="0.5" stroke-dasharray="5 3" class="prf-edge" style="animation-delay:0.9s"/>
          <line x1="200" y1="110" x2="200" y2="20" stroke="#0891b2" stroke-width="1.5" opacity="0.5" stroke-dasharray="5 3" class="prf-edge" style="animation-delay:1.2s"/>
          <line x1="200" y1="110" x2="200" y2="200" stroke="#0891b2" stroke-width="1.5" opacity="0.5" stroke-dasharray="5 3" class="prf-edge" style="animation-delay:1.5s"/>
          <circle cx="80" cy="50" r="18" fill="#0f172a" stroke="#06b6d4" stroke-width="2" filter="url(#nd)" class="prf-node"/>
          <circle cx="80" cy="170" r="18" fill="#0f172a" stroke="#22d3ee" stroke-width="2" filter="url(#nd)" class="prf-node" style="animation-delay:0.3s"/>
          <circle cx="320" cy="50" r="18" fill="#0f172a" stroke="#06b6d4" stroke-width="2" filter="url(#nd)" class="prf-node" style="animation-delay:0.6s"/>
          <circle cx="320" cy="170" r="18" fill="#0f172a" stroke="#22d3ee" stroke-width="2" filter="url(#nd)" class="prf-node" style="animation-delay:0.9s"/>
          <circle cx="200" cy="20" r="18" fill="#0f172a" stroke="#0891b2" stroke-width="2" filter="url(#nd)" class="prf-node" style="animation-delay:1.2s"/>
          <circle cx="200" cy="200" r="18" fill="#0f172a" stroke="#0891b2" stroke-width="2" filter="url(#nd)" class="prf-node" style="animation-delay:1.5s"/>
          <circle cx="200" cy="110" r="28" fill="rgba(6,182,212,0.15)" stroke="#06b6d4" stroke-width="2.5" filter="url(#nd)" class="prf-hub"/>
          <text x="200" y="115" text-anchor="middle" fill="#22d3ee" font-size="9" font-weight="700">CORE</text>
        </svg>
        <div class="prf-legend">
          <div class="prf-stat">0.82 <span>Revenue–Profit</span></div>
          <div class="prf-stat">0.74 <span>Units–Revenue</span></div>
          <div class="prf-stat">0.61 <span>Cost–Margin</span></div>
        </div>
      </div>`
    );

  } else if (stage === 'insights') {
    els.stagePovPanel.innerHTML = mk(
      '#f59e0b',
      '<svg style="width:22px;height:22px;vertical-align:middle;margin-right:10px;" fill="none" stroke="#f59e0b" stroke-width="2" viewBox="0 0 24 24"><path d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"/></svg>',
      'Strategic Business Insights',
      'Correlating discovered data patterns to business implications and drafting actionable McKinsey-grade executive strategy recommendations...',
      `<div class="pov-insights-full">
        <div class="pif-orb"></div>
        <div class="pif-cards">
          <div class="pif-card" style="animation-delay:0s;border-color:rgba(245,158,11,0.35)">
            <div class="pif-card-icon" style="background:rgba(245,158,11,0.15);color:#f59e0b;">&#x1F4A1;</div>
            <div><div class="pif-card-title">Key Driver Analysis</div><div class="pif-card-desc">Identifying top revenue and growth levers across all business segments</div></div>
          </div>
          <div class="pif-card" style="animation-delay:0.4s;border-color:rgba(239,68,68,0.35)">
            <div class="pif-card-icon" style="background:rgba(239,68,68,0.15);color:#ef4444;">&#x26A0;&#xFE0F;</div>
            <div><div class="pif-card-title">Risk &amp; Opportunity Matrix</div><div class="pif-card-desc">Mapping upside opportunities against operational risk vectors</div></div>
          </div>
          <div class="pif-card" style="animation-delay:0.8s;border-color:rgba(34,197,94,0.35)">
            <div class="pif-card-icon" style="background:rgba(34,197,94,0.15);color:#22c55e;">&#x2705;</div>
            <div><div class="pif-card-title">Strategic Recommendations</div><div class="pif-card-desc">Drafting board-level action roadmap with prioritized initiatives</div></div>
          </div>
        </div>
      </div>`
    );

  } else if (stage === 'predictive') {
    els.stagePovPanel.innerHTML = `
      <div class="pov-header">
        <div class="pov-title"><i data-lucide="cpu" style="width:20px; height:20px; color:#a855f7; vertical-align:middle; margin-right:8px;"></i> Predictive Auto-ML Engine</div>
        <div class="pov-desc">Training Scikit-Learn Auto-ML models, evaluating Random Forest decision trees, and extracting quantitative feature importance drivers...</div>
      </div>
      <div class="pov-content">
        <div class="anim-predictive-wrap" style="height:160px;">
          <div style="font-size:0.82rem; font-weight:600; color:#c084fc; display:flex; justify-content:space-between;">
            <span>Target Feature Importance Weight Matrix</span><span>Scikit-Learn ML</span>
          </div>
          <div class="anim-ml-meter-bar"><div class="anim-ml-meter-fill" style="animation-delay: 0s;"></div></div>
          <div class="anim-ml-meter-bar"><div class="anim-ml-meter-fill" style="animation-delay: 0.5s;"></div></div>
          <div class="anim-ml-meter-bar"><div class="anim-ml-meter-fill" style="animation-delay: 1.0s;"></div></div>
        </div>
      </div>`;

  } else if (stage === 'anomaly') {
    els.stagePovPanel.innerHTML = `
      <div class="pov-header">
        <div class="pov-title"><i data-lucide="shield-alert" style="width:20px; height:20px; color:#ef4444; vertical-align:middle; margin-right:8px;"></i> Anomaly & Risk Auditor</div>
        <div class="pov-desc">Scrutinizing distributions for statistical IQR/Z-score outliers, extreme variance, and compliance risk factors...</div>
      </div>
      <div class="pov-content">
        <div class="anim-anomaly-wrap" style="height:160px;">
          <div class="anim-radar-circle">
            <div class="anim-radar-sweep"></div>
            <div class="anim-blip-red" style="top:25px; left:40px;"></div>
            <div class="anim-blip-red" style="bottom:30px; right:45px; animation-delay:0.6s;"></div>
          </div>
          <div style="margin-left:24px; display:flex; flex-direction:column; gap:6px;">
            <div style="font-size:0.85rem; font-weight:700; color:#ef4444;">🛡️ Scanning IQR & Z-score Outliers</div>
            <div style="font-size:0.78rem; color:var(--text-secondary);">Auditing dataset variance for risk spikes...</div>
          </div>
        </div>
      </div>`;

  } else if (stage === 'trend') {
    els.stagePovPanel.innerHTML = `
      <div class="pov-header">
        <div class="pov-title"><i data-lucide="trending-up" style="width:20px; height:20px; color:#14b8a6; vertical-align:middle; margin-right:8px;"></i> Time-Series Trend Analyst</div>
        <div class="pov-desc">Detecting temporal columns and calculating trajectory momentum & YoY growth projections...</div>
      </div>
      <div class="pov-content" style="overflow:visible !important; padding: 24px;">
        <div class="anim-trend-wrap" style="height:240px; overflow:visible !important;">
          <svg class="anim-trend-svg" viewBox="0 0 240 100" style="overflow:visible !important;">
            <defs>
              <linearGradient id="trendGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#14b8a6" />
                <stop offset="50%" stop-color="#2dd4bf" />
                <stop offset="100%" stop-color="#06b6d4" />
              </linearGradient>
              <filter id="trendGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            <!-- Unclipped smooth curve remaining well within viewBox bounds -->
            <path class="anim-trend-line" d="M 15 80 Q 60 40, 110 58 T 180 28 T 225 32" stroke="url(#trendGrad)" filter="url(#trendGlow)"></path>
            <!-- Interactive Data Points -->
            <circle cx="15" cy="80" r="5" class="trend-node-dot" data-info="Start Baseline: 100% (Historical Base)" />
            <circle cx="60" cy="40" r="5" class="trend-node-dot" data-info="Q1 Trajectory: +28.4% YoY Expansion" />
            <circle cx="110" cy="58" r="5" class="trend-node-dot" data-info="Q2 Mid-Cycle Adjustment: +19.1% Growth" />
            <circle cx="180" cy="28" r="6" class="trend-node-dot active-pulse" data-info="Q3 Forecast Peak: +76.5% CAGR Horizon" />
            <circle cx="225" cy="32" r="5" class="trend-node-dot" data-info="Q4 Steady-State Stabilization" />
          </svg>
          <div class="trend-hover-badge" id="trendHoverBadge">Hover data nodes to inspect trajectory metrics</div>
        </div>
      </div>`;

    setTimeout(() => {
      const dots = els.stagePovPanel.querySelectorAll('.trend-node-dot');
      const badge = els.stagePovPanel.querySelector('#trendHoverBadge');
      if (dots && badge) {
        dots.forEach(dot => {
          dot.addEventListener('mouseenter', () => {
            badge.textContent = dot.getAttribute('data-info') || 'Trajectory node active';
            badge.style.color = '#ffffff';
            badge.style.background = 'rgba(45, 212, 191, 0.3)';
          });
          dot.addEventListener('mouseleave', () => {
            badge.textContent = 'Hover data nodes to inspect trajectory metrics';
            badge.style.color = '#2dd4bf';
            badge.style.background = 'rgba(20, 184, 166, 0.12)';
          });
        });
      }
    }, 50);

  } else if (stage === 'visualization') {
    els.stagePovPanel.innerHTML = `
      <div class="pov-header">
        <div class="pov-title"><i data-lucide="image" style="width:20px; height:20px; color:#ec4899; vertical-align:middle; margin-right:8px;"></i> Visual Intelligence Compiler</div>
        <div class="pov-desc">Writing corporate Seaborn/Matplotlib visualization scripts and compiling high-resolution PNG plots...</div>
      </div>
      <div class="pov-content">
        <div class="anim-viz-wrap" style="height:160px;">
          <div class="anim-viz-card"><div class="anim-bar-grow" style="animation-delay:0s;"></div></div>
          <div class="anim-viz-card"><div class="anim-bar-grow" style="animation-delay:0.4s;"></div></div>
          <div class="anim-viz-card"><div class="anim-bar-grow" style="animation-delay:0.8s;"></div></div>
        </div>
      </div>`;

  } else if (stage === 'plotly') {
    els.stagePovPanel.innerHTML = `
      <div class="pov-header">
        <div class="pov-title"><i data-lucide="bar-chart-3" style="width:20px; height:20px; color:#10b981; vertical-align:middle; margin-right:8px;"></i> Interactive Dashboard Builder</div>
        <div class="pov-desc">Building zoomable, hoverable Plotly structures and generating the final analytical results suite...</div>
      </div>
      <div class="pov-content">
        <div class="anim-viz-wrap" style="border-color:rgba(16,185,129,0.3); height:160px;">
          <div class="anim-viz-card" style="border-color:rgba(16,185,129,0.4);"><div class="anim-bar-grow" style="background:linear-gradient(180deg, #10b981 0%, #06b6d4 100%);"></div></div>
          <div class="anim-viz-card" style="border-color:rgba(16,185,129,0.4);"><div class="anim-bar-grow" style="background:linear-gradient(180deg, #10b981 0%, #06b6d4 100%); animation-delay:0.5s;"></div></div>
          <div class="anim-viz-card" style="border-color:rgba(16,185,129,0.4);"><div class="anim-bar-grow" style="background:linear-gradient(180deg, #10b981 0%, #06b6d4 100%); animation-delay:1s;"></div></div>
        </div>
      </div>`;
  }

  if (window.lucide) lucide.createIcons();
}

function markStage(stage, status) {
  if (status === 'active') {
    queueStagePov(stage);
  } else {
    const el = document.querySelector(`.stage-item[data-stage="${stage}"]`);
    if (el) {
      el.classList.remove('active');
      el.classList.add(status);
    }
  }
}

let _activeStage = null;
const STAGE_ORDER = ['cleaning', 'assumptions', 'quant', 'visualization', 'insights'];

function updateProgressTrack(newStage) {
  const newIdx = STAGE_ORDER.indexOf(newStage);
  if (newIdx === -1) return;

  const currentIdx = STAGE_ORDER.indexOf(_activeStage);
  
  // We only progress forward. If newIdx is less than or equal to currentIdx, ignore.
  if (newIdx <= currentIdx) return;

  // Mark all stages before newStage as done
  for (let i = 0; i < newIdx; i++) {
    markStage(STAGE_ORDER[i], 'done');
  }

  // Mark newStage as active
  _activeStage = newStage;
  markStage(newStage, 'active');

  // Update notification stage text
  const labels = {
    cleaning:      'Cleaning & profiling dataset...',
    assumptions:   'Modeling semantics & assumptions...',
    quant:         'Running deterministic quant engine...',
    visualization: 'Designing & compiling BI dashboard...',
    insights:      'Synthesizing decisions & alerts...'
  };
  const text = labels[newStage] || 'Analysing...';
  const el = $('notifActiveJob');
  if (el) el.textContent = text;
  addNotification('Stage Transition', `Analysis transitioned to stage: ${newStage}`);

  // Update Multi-Agent Progress Stepper
  updatePipelineStepper(newStage);
}

function updatePipelineStepper(newStage) {
  const stepper = document.getElementById('pipelineProgressStepper');
  if (!stepper) return;

  const badge = document.getElementById('stepperStatusBadge');
  const items = stepper.querySelectorAll('.stepper-item');

  const stageMap = {
    cleaning: 1,
    relations: 2,
    insights: 3,
    visualization: 4,
    predictive: 5,
    anomaly: 6,
    trend: 7,
    plotly: 8,
    completed: 9
  };

  const currentNum = stageMap[newStage] || 0;

  items.forEach((item) => {
    const agent = item.getAttribute('data-agent');
    const agentNum = agent === 'cleaner' ? 1
      : agent === 'relation' ? 2
      : agent === 'insights' ? 3
      : agent === 'visualizer' || agent === 'visualization' ? 4
      : agent === 'predictive' ? 5
      : agent === 'anomaly' ? 6
      : agent === 'trend' ? 7
      : 8;
    item.classList.remove('active', 'completed');
    if (agentNum < currentNum || newStage === 'completed') {
      item.classList.add('completed');
    } else if (agentNum === currentNum) {
      item.classList.add('active');
    }
  });

  if (badge) {
    if (newStage === 'completed') {
      badge.textContent = '✓ Pipeline Completed';
      badge.style.color = '#10b981';
      badge.style.borderColor = 'rgba(16,185,129,0.3)';
    } else if (currentNum > 0) {
      badge.textContent = `Running Stage ${currentNum}/8...`;
      badge.style.color = '#ff6b6e';
      badge.style.borderColor = 'rgba(255,107,110,0.3)';
    }
  }
}

function inferStageFromLog(line) {
  const ll = line.toLowerCase();

  if (ll.includes('[stage 1/5]') || ll.includes('cleaning & semantic profiling') || ll.includes('data clean')) {
    return 'cleaning';
  }
  if (ll.includes('[stage 2/5]') || ll.includes('semantic model & assumptions')) {
    return 'assumptions';
  }
  if (ll.includes('[stage 3/5]') || ll.includes('deterministic quant engine')) {
    return 'quant';
  }
  if (ll.includes('[stage 4/5]') || ll.includes('bi dashboard') || ll.includes('visualization')) {
    return 'visualization';
  }
  if (ll.includes('[stage 5/5]') || ll.includes('decisions & automation') || ll.includes('insights')) {
    return 'insights';
  }
  return null;
}

// Show all 5 stages of the Agentic Orchestrator cleanly
function syncStageTrackToSelection() {
  document.querySelectorAll('.stage-item').forEach(el => {
    const stage = el.getAttribute('data-stage');
    if (STAGE_ORDER.includes(stage)) {
      el.style.display = '';
      el.classList.remove('hidden');
    } else {
      el.style.display = 'none';
      el.classList.add('hidden');
    }
  });
}

// Objective warning modal (Yes/No). If the user confirms, onConfirm() runs.
function openObjectiveWarning(onConfirm) {
  const modal = $('objectiveWarnModal');
  if (!modal) { onConfirm(); return; }
  modal.classList.remove('hidden');

  const continueBtn = $('objWarnContinueBtn');
  const goBackBtn   = $('objWarnGoBackBtn');
  const closeBtn    = $('closeObjWarnModal');

  const cleanup = () => {
    modal.classList.add('hidden');
    if (continueBtn) continueBtn.onclick = null;
    if (goBackBtn)   goBackBtn.onclick   = null;
    if (closeBtn)    closeBtn.onclick     = null;
  };

  if (continueBtn) continueBtn.onclick = () => { cleanup(); onConfirm(); };
  if (goBackBtn)   goBackBtn.onclick   = () => { cleanup(); reopeningConfigModal(); };
  if (closeBtn)    closeBtn.onclick    = () => { cleanup(); reopeningConfigModal(); };
}

// Re-open the analysis config modal so the user can add an objective.
function reopeningConfigModal() {
  const modal = $('configModal');
  if (modal) modal.classList.remove('hidden');
  const goalInput = $('configProjectGoal');
  if (goalInput) { goalInput.focus(); }
}

// ── Feedback / Report / Feature / Bug submission ──
function setupFeedbackModal() {
  const open = () => {
    const m = $('feedbackModal');
    if (m) m.classList.remove('hidden');
  };
  const close = () => {
    const m = $('feedbackModal');
    if (m) m.classList.add('hidden');
    const st = $('feedbackStatus');
    if (st) st.textContent = '';
  };

  const fbBtn = $('sidebarFeedbackBtn');
  if (fbBtn) fbBtn.addEventListener('click', open);
  const cancelBtn = $('feedbackCancelBtn');
  if (cancelBtn) cancelBtn.addEventListener('click', close);
  const closeBtn = $('closeFeedbackModal');
  if (closeBtn) closeBtn.addEventListener('click', close);

  const submitBtn = $('feedbackSubmitBtn');
  if (submitBtn) submitBtn.addEventListener('click', async () => {
    const type = $('feedbackType')?.value || 'feedback';
    const name = $('feedbackName')?.value?.trim() || '';
    const email = $('feedbackEmail')?.value?.trim() || '';
    const message = $('feedbackMessage')?.value?.trim() || '';
    const statusEl = $('feedbackStatus');

    if (!name) {
      if (statusEl) { statusEl.style.color = '#f59e0b'; statusEl.textContent = 'Please enter your name.'; }
      $('feedbackName')?.focus();
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      if (statusEl) { statusEl.style.color = '#f59e0b'; statusEl.textContent = 'Please enter a valid email address.'; }
      $('feedbackEmail')?.focus();
      return;
    }
    if (!message) {
      if (statusEl) { statusEl.style.color = '#f59e0b'; statusEl.textContent = 'Please enter a message before sending.'; }
      $('feedbackMessage')?.focus();
      return;
    }
    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending…';
    if (statusEl) { statusEl.style.color = 'var(--text-secondary)'; statusEl.textContent = 'Submitting your report…'; }
    try {
      const fd = new FormData();
      fd.append('feedback_type', type);
      fd.append('name', name);
      fd.append('email', email);
      fd.append('message', message);
      const res = await fetch('/api/feedback', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Submission failed.');
      if (statusEl) { statusEl.style.color = '#10b981'; statusEl.textContent = data.message || 'Sent! Thank you.'; }
      if ($('feedbackMessage')) $('feedbackMessage').value = '';
      setTimeout(close, 1600);
    } catch (e) {
      if (statusEl) { statusEl.style.color = '#ef4444'; statusEl.textContent = e.message || 'Failed to send.'; }
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Send to Team';
    }
  });
}
setupFeedbackModal();

function startSSEStream(sessionId) {
  // Close any existing stream
  if (state.sseSource) { state.sseSource.close(); state.sseSource = null; }

  // Reset stage indicators
  $$('.stage-item').forEach(el => el.classList.remove('active','done'));
  // Only show the stages the user actually selected
  syncStageTrackToSelection();
  els.logOutput.innerHTML = '';
  _activeStage = null;

  // Instantly start stage 1 (cleaning) POV animation
  queueStagePov('cleaning');

  // Show topbar stop button next to the bell icon
  const topbarStopBtn = $('topbarStopBtn');
  if (topbarStopBtn) topbarStopBtn.classList.remove('hidden');

  // Initialize and show the top-right notification toast
  const notif = $('analysisNotification');
  if (notif) {
    notif.classList.remove('hidden', 'complete');
    const notifTitle = notif.querySelector('.notif-title');
    if (notifTitle) notifTitle.textContent = 'Crewlyze Analysis Active';
    const activeJobEl = $('notifActiveJob');
    if (activeJobEl) activeJobEl.textContent = 'Initializing...';
    const timerEl = $('notifTimer');
    if (timerEl) timerEl.textContent = '00:00';
    const btnMax = $('btnMaximizeNotif');
    if (btnMax) {
      btnMax.textContent = 'View';
      btnMax.onclick = () => {
        showScreen('running');
      };
    }
  }

  // Setup the elapsed timer
  if (window.notifTimerInterval) { clearInterval(window.notifTimerInterval); }
  window.notifElapsedSeconds = 0;
  window.notifTimerInterval = setInterval(() => {
    window.notifElapsedSeconds++;
    const mins = Math.floor(window.notifElapsedSeconds / 60).toString().padStart(2, '0');
    const secs = (window.notifElapsedSeconds % 60).toString().padStart(2, '0');
    const timerEl = $('notifTimer');
    if (timerEl) timerEl.textContent = `${mins}:${secs}`;
  }, 1000);

  const src = new EventSource(`/api/analyze/stream?session_id=${sessionId}`);
  state.sseSource = src;

  src.onmessage = e => {
    const line = e.data;

    if (line === '[EOF]') {
      src.close();
      state.sseSource = null;
      // Mark all VISIBLE stages as done (green) on successful completion
      STAGE_ORDER.forEach(s => {
        const el = document.querySelector(`.stage-item[data-stage="${s}"]`);
        if (el && el.style.display !== 'none') markStage(s, 'done');
      });
      updatePipelineStepper('completed');

      // Finalize notification & topbar controls
      const topbarStopBtn = $('topbarStopBtn');
      if (topbarStopBtn) topbarStopBtn.classList.add('hidden');
      if (window.notifTimerInterval) { clearInterval(window.notifTimerInterval); window.notifTimerInterval = null; }
      if (notif) {
        notif.classList.add('complete');
        const notifTitle = notif.querySelector('.notif-title');
        if (notifTitle) notifTitle.textContent = 'Analysis Completed!';
        const activeJobEl = $('notifActiveJob');
        if (activeJobEl) activeJobEl.textContent = 'Results are ready.';
        const btnMax = $('btnMaximizeNotif');
        if (btnMax) {
          btnMax.textContent = 'View Results';
          btnMax.onclick = () => {
            notif.classList.add('hidden');
            loadResults(sessionId);
          };
        }
        // Auto-dismiss after 2 seconds
        setTimeout(() => {
          if (notif && notif.classList.contains('complete')) {
            notif.classList.add('hidden');
          }
        }, 2000);
      }

      appendLog('Analysis complete! Loading results…');
      setStatus('● Loading…', 'running');
      addNotification('Analysis Completed', 'Pipeline finished successfully!', 'success');
      setTimeout(() => loadResults(sessionId), 1500);
      return;
    }

    appendLog(line);

    // Rate Limit & Cooldown timer trigger + Timeout alert
    const lowerLine = line.toLowerCase();
    if (lowerLine.includes('rate limit') || lowerLine.includes('rate-limit') || lowerLine.includes('429') || lowerLine.includes('too many requests') || (lowerLine.includes('back-off') && lowerLine.includes('sleep'))) {
      startRateLimitCooldownTimer(60);
    } else if (lowerLine.includes('apitimeouterror') || (lowerLine.includes('timeout') && (lowerLine.includes('alert') || lowerLine.includes('warning')))) {
      if (typeof toast === 'function') {
        toast('⚠️ LLM Timeout Alert: API request timed out. Using statistical auto-healing fallback.', 'warning', 6000);
      }
    }

    // Infer stage transitions and update progress track
    const stage = inferStageFromLog(line);
    if (stage) {
      updateProgressTrack(stage);
    }
  };

  let _rateLimitTimerInterval = null;
  function startRateLimitCooldownTimer(seconds = 60) {
    if (_rateLimitTimerInterval) {
      clearInterval(_rateLimitTimerInterval);
      _rateLimitTimerInterval = null;
    }

    const existing = document.getElementById('rateLimitBanner');
    if (existing) existing.remove();

    let remaining = seconds;
    const banner = document.createElement('div');
    banner.id = 'rateLimitBanner';
    banner.className = 'rate-limit-cooldown-banner';
    banner.innerHTML = `
      <div class="rl-header">
        <div class="rl-pulse-ring"></div>
        <div>
          <div class="rl-title">⚠️ API Rate Limit Cooldown Active</div>
          <div class="rl-subtitle">Provider rate limit encountered. Auto-retrying pipeline in <strong id="rlCountdownText" style="color:#ef4444;">${remaining}s</strong>...</div>
        </div>
      </div>
      <div class="rl-progress-bar-container">
        <div id="rlProgressBar" class="rl-progress-bar-fill" style="width: 100%;"></div>
      </div>
      <div class="rl-actions">
        <button id="rlRetryNowBtn" class="btn-primary btn-xs" style="background:#ef4444; border-color:#ef4444;">⚡ Skip &amp; Retry Now</button>
        <span class="rl-ack-badge">🛡️ Adaptive cooldown active to protect provider quota</span>
      </div>
    `;

    if (els.stagePovPanel) {
      els.stagePovPanel.prepend(banner);
    }

    const countdownText = banner.querySelector('#rlCountdownText');
    const progressBar = banner.querySelector('#rlProgressBar');
    const retryBtn = banner.querySelector('#rlRetryNowBtn');

    if (retryBtn) {
      retryBtn.onclick = () => {
        if (_rateLimitTimerInterval) {
          clearInterval(_rateLimitTimerInterval);
          _rateLimitTimerInterval = null;
        }
        banner.remove();
        if (typeof toast === 'function') toast('⚡ Skip requested: Resuming LLM execution stream...', 'info', 3000);
      };
    }

    _rateLimitTimerInterval = setInterval(() => {
      remaining--;
      if (countdownText) countdownText.textContent = `${remaining}s`;
      if (progressBar) progressBar.style.width = `${Math.max(0, (remaining / seconds) * 100)}%`;

      if (remaining <= 0) {
        clearInterval(_rateLimitTimerInterval);
        _rateLimitTimerInterval = null;
        banner.remove();
        if (typeof toast === 'function') toast('🔄 Cooldown complete! Resuming analysis execution...', 'success', 4000);
      }
    }, 1000);
  }

  src.onerror = () => {
    src.close();
    state.sseSource = null;
    
    // Hide topbar stop button
    const topbarStopBtn = $('topbarStopBtn');
    if (topbarStopBtn) topbarStopBtn.classList.add('hidden');
    
    // Stop the timer on error
    if (window.notifTimerInterval) { clearInterval(window.notifTimerInterval); window.notifTimerInterval = null; }
    if (notif) {
      notif.classList.add('complete');
      const notifTitle = notif.querySelector('.notif-title');
      if (notifTitle) notifTitle.textContent = 'Analysis Finished';
      const activeJobEl = $('notifActiveJob');
      if (activeJobEl) activeJobEl.textContent = 'Stream finalized.';
      const btnMax = $('btnMaximizeNotif');
      if (btnMax) {
        btnMax.textContent = 'View Results';
        btnMax.onclick = () => {
          notif.classList.add('hidden');
          loadResults(sessionId);
        };
      }
      // Auto-dismiss after 2 seconds
      setTimeout(() => {
        if (notif && notif.classList.contains('complete')) {
          notif.classList.add('hidden');
        }
      }, 2000);
    }

    addNotification('Analysis Finished', 'Pipeline stream finalized.', 'info');
    // Try to load results anyway
    setTimeout(() => loadResults(sessionId), 2000);
  };
}

els.clearLogBtn.addEventListener('click', () => { els.logOutput.innerHTML = ''; });

async function stopCurrentAnalysis() {
  const sessionId = state.uploadedSession || state.activeProject?.id;
  if (!sessionId) return;

  if (confirm('Are you sure you want to stop the ongoing analysis?')) {
    if (state.sseSource) {
      state.sseSource.close();
      state.sseSource = null;
    }
    if (window.notifTimerInterval) {
      clearInterval(window.notifTimerInterval);
      window.notifTimerInterval = null;
    }

    const notif = $('analysisNotification');
    if (notif) notif.classList.add('hidden');
    const topbarStopBtn = $('topbarStopBtn');
    if (topbarStopBtn) topbarStopBtn.classList.add('hidden');

    try {
      const fd = new FormData();
      fd.append('session_id', sessionId);
      await fetch('/api/analyze/stop', { method: 'POST', body: fd });
    } catch (e) {
      console.warn('Stop request error:', e);
    }

    if (state.activeProject) {
      state.activeProject.status = 'failed';
    }
    renderProjectsList();
    setStatus('● Stopped', 'failed');
    addNotification('Analysis Stopped', 'The active pipeline task was cancelled by user.', 'warning');
    toast('Analysis stopped.', 'info');
    showScreen('hub');
  }
}

// Bind single Topbar Stop button & dismiss listener
$('topbarStopBtn')?.addEventListener('click', stopCurrentAnalysis);
$('dismissNotif')?.addEventListener('click', (e) => {
  e.stopPropagation();
  $('analysisNotification')?.classList.add('hidden');
});

// ────────────────────────────────────────────────────────────────────────────
// Load & Render Results
// ────────────────────────────────────────────────────────────────────────────
async function loadResults(sessionId, retryCount = 0) {
  // Check if we have cached results for this session
  if (state.resultsCache[sessionId]) {
    const data = state.resultsCache[sessionId];
    state.results = data;
    if (data.preview && data.preview.length) {
      state.columns = Object.keys(data.preview[0]);
    }
    if (state.activeProject) state.activeProject.status = 'completed';
    setStatus('● Complete', 'complete');
    if (els.agenticPlaceholder) els.agenticPlaceholder.classList.add('hidden');
    if (els.agenticTabsBar) els.agenticTabsBar.classList.remove('hidden');
    if (els.agenticTabPanels) els.agenticTabPanels.classList.remove('hidden');
    renderDashboard(data, sessionId);
    copyLogsToResults();
    showScreen('results');
    return;
  }

  try {
    const res = await fetch(`/api/results?session_id=${sessionId}`);
    if (!res.ok) throw new Error('Results not ready');
    const data = await res.json();

    if (data.ready === false) {
      throw new Error('Results pending');
    }

    if (data.error) {
      setStatus('● Error', 'error');
      toast('Analysis failed: ' + data.error, 'error');
      if (state.activeProject) {
        state.activeProject.status = 'failed';
        loadProjects();
      }
      showScreen('landing');
      return;
    }

    // Cache the retrieved results
    state.resultsCache[sessionId] = data;

    const wasRunning = els.runningScreen.classList.contains('active');

    state.results = data;

    // Extract column info from preview
    if (data.preview && data.preview.length) {
      state.columns = Object.keys(data.preview[0]);
    }

    // Update project status
    if (state.activeProject) state.activeProject.status = 'completed';
    loadProjects();
    setStatus('● Complete', 'complete');

    if (els.agenticPlaceholder) els.agenticPlaceholder.classList.add('hidden');
    if (els.agenticTabsBar) els.agenticTabsBar.classList.remove('hidden');
    if (els.agenticTabPanels) els.agenticTabPanels.classList.remove('hidden');

    renderDashboard(data, sessionId);
    
    // Copy live agent logs to the results screen
    copyLogsToResults();
    
    if (wasRunning) {
      switchSection('agentic');
    }
    
    showScreen('results');
  } catch (e) {
    // Results not ready yet, retry up to 15 times (~37 seconds)
    if (retryCount < 15) {
      setTimeout(() => loadResults(sessionId, retryCount + 1), 2500);
    } else {
      setStatus('● Error', 'error');
      toast('Analysis failed: Server timed out producing results.', 'error');
      if (state.activeProject) {
        state.activeProject.status = 'failed';
        loadProjects();
      }
      showScreen('landing');
    }
  }
}

function syncTabsToSelection(data) {
  // Determine what the user selected. Prefer the backend's authoritative list,
  // fall back to what the client captured at run time.
  let selected = (data && Array.isArray(data.selected_tasks) && data.selected_tasks.length)
    ? data.selected_tasks
    : (data && typeof data.selected_tasks === 'string' && data.selected_tasks.trim())
      ? data.selected_tasks.split(',').map(s => s.trim()).filter(Boolean)
      : (state.selectedTasks && state.selectedTasks.length ? state.selectedTasks : []);

  const selectedSet = new Set(selected.map(s => s.toLowerCase()));

  // These three are opt-in advanced analyses — hide them in the nav if not chosen.
  const optionalTabs = ['predictive', 'anomaly', 'trend'];

  // Hide tab buttons not in the selection
  els.tabBtns.forEach(btn => {
    const tab = btn.dataset.tab;
    if (optionalTabs.includes(tab)) {
      btn.classList.toggle('hidden', !selectedSet.has(tab));
    }
  });
  // Hide their panels too
  els.tabPanels.forEach(panel => {
    const id = panel.id.replace('panel-', '');
    if (optionalTabs.includes(id)) {
      panel.classList.toggle('hidden', !selectedSet.has(id));
      if (!selectedSet.has(id)) panel.classList.remove('active');
    }
  });

  // If the currently-active tab got hidden, fall back to a visible one
  const activeBtn = document.querySelector('.tab-btn.active');
  if (activeBtn && activeBtn.classList.contains('hidden')) {
    const firstVisible = els.tabBtns.find(b => !b.classList.contains('hidden'));
    if (firstVisible) activateTab(firstVisible.dataset.tab);
  }

  // Also blank the renderer content for unselected tabs so a stale result can't show
  if (!selectedSet.has('predictive') && $('predAgentText')) $('predAgentText').innerHTML = '';
  if (!selectedSet.has('anomaly') && $('anomalyAgentText')) $('anomalyAgentText').innerHTML = '';
  if (!selectedSet.has('trend') && $('trendAgentText')) $('trendAgentText').innerHTML = '';
}

function renderDashboard(data, sessionId) {
  syncTabsToSelection(data);

  renderStats(data);
  renderExecutiveBIStrip(data);
  renderAssumptions(data, sessionId);
  renderSlicersBar(data, sessionId);
  renderPreview(data.preview || []);
  renderCleaning(data.cleaning_steps || '');
  renderRelations(data.relations || '');
  renderInsights(data.insights || '');
  renderCharts(data.plotly_charts || [], data.png_charts || [], sessionId);
  renderPredictive(data.predictive || '');
  renderAnomaly(data.anomaly || '');
  renderTrend(data.trend || '');
  renderVizCode(data.code || '');
  setupExport(sessionId);
  resetChat();

  // Set dimensions text in Chat Preview
  if (els.chatPreviewDims) {
    els.chatPreviewDims.textContent = `(${data.rows_count?.toLocaleString() || 0} rows × ${data.cols_count || 0} columns)`;
  }
  
  // Default to AI Chat section
  switchSection('chat');

  // Activate Assumptions & Model tab first inside agentic area
  activateTab('assumptions');
}

// ── Executive BI Scorecards & Triggered Automation Alerts ──────────────────
function renderExecutiveBIStrip(data) {
  const container = $('biExecutiveStrip');
  if (!container) return;

  const kpiCards = data.dashboard_spec?.kpi_cards || [];
  const alerts = data.triggered_alerts || [];
  if (!kpiCards.length && !alerts.length) {
    container.innerHTML = '';
    return;
  }

  const kpiHtml = kpiCards.length ? `
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:12px; margin-bottom:${alerts.length ? '12px' : '0'};">
      ${kpiCards.map(c => {
        const numVal = typeof c.value === 'number' ? c.value.toLocaleString(undefined, { maximumFractionDigits: 2 }) : escHtml(String(c.value ?? '—'));
        return `
          <div style="background:linear-gradient(135deg, rgba(124,58,237,0.12), rgba(6,182,212,0.06)); border:1px solid rgba(167,139,250,0.28); border-radius:10px; padding:12px 14px;">
            <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.04em; color:var(--text-secondary); margin-bottom:4px;">${escHtml(c.label || c.metric || 'KPI')}</div>
            <div style="font-size:1.25rem; font-weight:700; color:#fff;">${numVal}</div>
          </div>
        `;
      }).join('')}
    </div>
  ` : '';

  const alertsHtml = alerts.length ? `
    <div style="display:flex; flex-direction:column; gap:8px;">
      ${alerts.map(a => {
        const isCrit = a.severity === 'critical';
        const border = isCrit ? 'rgba(239,68,68,0.45)' : 'rgba(245,158,11,0.45)';
        const bg = isCrit ? 'rgba(239,68,68,0.10)' : 'rgba(245,158,11,0.10)';
        const badgeColor = isCrit ? '#ef4444' : '#f59e0b';
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; background:${bg}; border:1px solid ${border}; border-radius:8px; padding:10px 14px;">
            <div style="font-size:0.84rem; color:#f4f4f5;">
              <strong style="color:${badgeColor}; text-transform:uppercase; font-size:0.72rem; margin-right:8px;">[${escHtml(a.severity || 'alert')}]</strong>
              <span>${escHtml(a.action || a.metric)}</span>
            </div>
            <span style="font-size:0.75rem; color:var(--text-secondary);">Actual: ${escHtml(String(a.actual_value))} (Threshold ${escHtml(String(a.operator))} ${escHtml(String(a.threshold))})</span>
          </div>
        `;
      }).join('')}
    </div>
  ` : '';

  container.innerHTML = kpiHtml + alertsHtml;
}

// ── Interactive BI Slicers (Power BI / Tableau Cross-Filtering) ────────────
function renderSlicersBar(data, sessionId) {
  const bar = $('biSlicersBar');
  if (!bar) return;

  const slicers = data.slicers || {};
  const dims = Object.keys(slicers);
  if (!dims.length) {
    bar.classList.add('hidden');
    bar.innerHTML = '';
    return;
  }

  bar.classList.remove('hidden');
  bar.innerHTML = `
    <span style="font-size:0.75rem; font-weight:600; color:var(--text-secondary); text-transform:uppercase; letter-spacing:0.04em;">Slicers:</span>
    ${dims.map(dim => `
      <label style="display:inline-flex; align-items:center; gap:6px; font-size:0.78rem; color:#e4e4e7;">
        <span>${escHtml(dim)}</span>
        <select class="bi-slicer-select" data-dim="${escHtml(dim)}" style="background:rgba(255,255,255,0.06); color:#fff; border:1px solid var(--border-mid); border-radius:6px; padding:4px 8px; font-size:0.78rem;">
          <option value="ALL">All</option>
          ${(slicers[dim] || []).map(v => `<option value="${escHtml(v)}">${escHtml(v)}</option>`).join('')}
        </select>
      </label>
    `).join('')}
    <button id="biResetSlicersBtn" class="btn-ghost btn-xs" style="font-size:0.74rem; padding:4px 8px; border:1px solid var(--border-mid); border-radius:6px;">Reset</button>
  `;

  const applySlice = async () => {
    const filters = {};
    bar.querySelectorAll('.bi-slicer-select').forEach(sel => {
      if (sel.value && sel.value !== 'ALL') filters[sel.dataset.dim] = sel.value;
    });
    try {
      const resp = await fetch(`/api/projects/${encodeURIComponent(sessionId)}/slice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filters })
      });
      if (!resp.ok) throw new Error('Slice failed');
      const sliced = await resp.json();
      const updated = {
        ...data,
        dashboard_spec: { ...(data.dashboard_spec || {}), kpi_cards: sliced.kpi_cards || [] },
        plotly_charts: sliced.plotly_charts || []
      };
      renderExecutiveBIStrip(updated);
      renderCharts(updated.plotly_charts, data.png_charts || [], sessionId);
    } catch (err) {
      toast('Filter error: ' + err.message, 'error');
    }
  };

  bar.querySelectorAll('.bi-slicer-select').forEach(sel => {
    sel.addEventListener('change', applySlice);
  });

  const resetBtn = $('biResetSlicersBtn');
  if (resetBtn) {
    resetBtn.onclick = () => {
      bar.querySelectorAll('.bi-slicer-select').forEach(sel => { sel.value = 'ALL'; });
      applySlice();
    };
  }
}

// ── Semantic Model & Cleaned-Data Assumptions Renderer ─────────────────────
function renderAssumptions(data, sessionId) {
  const container = $('assumptionsContent');
  const kpiSelect = $('overridePrimaryKpiSelect');
  const reRunBtn = $('reOrchestrateBtn');
  if (!container) return;

  const a = data.assumptions || {};
  const roles = a.column_roles || {};
  const metricCols = Object.keys(roles).filter(c => roles[c] === 'metric');

  if (kpiSelect) {
    kpiSelect.innerHTML = metricCols.length
      ? metricCols.map(m => `<option value="${escHtml(m)}" ${m === a.primary_kpi ? 'selected' : ''}>${escHtml(m)}</option>`).join('')
      : '<option value="">No numeric KPI</option>';
  }

  if (reRunBtn) {
    reRunBtn.onclick = async () => {
      const selectedKpi = kpiSelect ? kpiSelect.value : '';
      reRunBtn.disabled = true;
      reRunBtn.textContent = 'Orchestrating...';
      try {
        const resp = await fetch(`/api/projects/${encodeURIComponent(sessionId)}/orchestrate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            use_llm: true,
            assumptions_override: selectedKpi ? { primary_kpi: selectedKpi } : {}
          })
        });
        if (!resp.ok) throw new Error('Re-orchestration failed');
        const updated = await resp.json();
        const merged = { ...data, ...updated, assumptions: updated.assumptions, dashboard_spec: updated.dashboard_spec, plotly_charts: (updated.plotly_charts || []).map(c => ({ title: c.title, fig_json: { data: c.data, layout: c.layout } })), automation_rules: updated.automation_rules, triggered_alerts: updated.triggered_alerts, insights: updated.insights };
        state.resultsCache[sessionId] = merged;
        renderDashboard(merged, sessionId);
        toast('Dashboard re-orchestrated with updated KPI assumption.', 'success');
      } catch (err) {
        toast('Re-orchestration error: ' + err.message, 'error');
      } finally {
        reRunBtn.disabled = false;
        reRunBtn.textContent = 'Re-Orchestrate';
      }
    };
  }

  if (!a || !Object.keys(a).length) {
    container.innerHTML = '<p class="text-secondary">No semantic assumptions recorded for this run.</p>';
    return;
  }

  const excluded = (a.excluded_identifiers || []).map(c => `<code style="background:rgba(255,255,255,0.08); padding:2px 6px; border-radius:4px; margin-right:4px;">${escHtml(c)}</code>`).join('') || '<span class="text-secondary">None</span>';
  const assumptionsList = (a.assumptions || []).map(item => `<li style="margin-bottom:6px;">${escHtml(item)}</li>`).join('');
  const hypothesesList = (a.hypotheses || []).map(item => `<li style="margin-bottom:6px;">${escHtml(item)}</li>`).join('');

  const roleRows = Object.entries(roles).map(([col, role]) => {
    const agg = (a.aggregations && a.aggregations[col]) ? a.aggregations[col] : '—';
    return `<tr><td style="padding:6px 10px; border-bottom:1px solid rgba(255,255,255,0.06);">${escHtml(col)}</td><td style="padding:6px 10px; border-bottom:1px solid rgba(255,255,255,0.06);">${escHtml(role)}</td><td style="padding:6px 10px; border-bottom:1px solid rgba(255,255,255,0.06);">${escHtml(agg)}</td></tr>`;
  }).join('');

  container.innerHTML = `
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-bottom:16px;">
      <div style="background:rgba(255,255,255,0.03); border:1px solid var(--border-low); border-radius:8px; padding:12px;">
        <div style="font-size:0.7rem; color:var(--text-secondary); text-transform:uppercase;">Primary Target KPI</div>
        <div style="font-size:1.05rem; font-weight:700; color:#fff; margin-top:4px;">${escHtml(a.primary_kpi || 'None')}</div>
      </div>
      <div style="background:rgba(255,255,255,0.03); border:1px solid var(--border-low); border-radius:8px; padding:12px;">
        <div style="font-size:0.7rem; color:var(--text-secondary); text-transform:uppercase;">Time Axis</div>
        <div style="font-size:1.05rem; font-weight:700; color:#fff; margin-top:4px;">${escHtml(a.time_column || 'Cross-sectional')}</div>
      </div>
      <div style="background:rgba(255,255,255,0.03); border:1px solid var(--border-low); border-radius:8px; padding:12px;">
        <div style="font-size:0.7rem; color:var(--text-secondary); text-transform:uppercase;">Excluded Identifiers</div>
        <div style="font-size:0.85rem; color:#fff; margin-top:6px;">${excluded}</div>
      </div>
    </div>
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:14px; margin-bottom:16px;">
      <div style="background:rgba(255,255,255,0.02); border:1px solid var(--border-low); border-radius:8px; padding:14px;">
        <h4 style="margin:0 0 8px 0; font-size:0.9rem; color:#fff;">Working Assumptions (Cleaned Data)</h4>
        <ul style="margin:0; padding-left:18px; font-size:0.84rem; color:#d4d4d8;">${assumptionsList}</ul>
      </div>
      <div style="background:rgba(255,255,255,0.02); border:1px solid var(--border-low); border-radius:8px; padding:14px;">
        <h4 style="margin:0 0 8px 0; font-size:0.9rem; color:#fff;">Business Hypotheses Tested</h4>
        <ul style="margin:0; padding-left:18px; font-size:0.84rem; color:#d4d4d8;">${hypothesesList || '<li>General exploratory segmentation</li>'}</ul>
      </div>
    </div>
    <div style="background:rgba(255,255,255,0.02); border:1px solid var(--border-low); border-radius:8px; padding:14px; overflow-x:auto;">
      <h4 style="margin:0 0 8px 0; font-size:0.9rem; color:#fff;">Semantic Column Roles &amp; Aggregations</h4>
      <table style="width:100%; border-collapse:collapse; font-size:0.82rem; color:#e4e4e7;">
        <thead><tr style="text-align:left; color:var(--text-secondary);"><th style="padding:6px 10px; border-bottom:1px solid rgba(255,255,255,0.1);">Column</th><th style="padding:6px 10px; border-bottom:1px solid rgba(255,255,255,0.1);">Role</th><th style="padding:6px 10px; border-bottom:1px solid rgba(255,255,255,0.1);">Aggregation</th></tr></thead>
        <tbody>${roleRows}</tbody>
      </table>
    </div>
  `;
}

// ── Predictive, Anomaly, and Trend Renderers ─────────────────────────────
function renderPredictive(text) {
  const container = $('predAgentText');
  const targetValEl = $('predTargetCol');
  const scoreValEl = $('predModelScore');
  const importanceEl = $('predFeatureImportanceList');

  if (container) {
    container.innerHTML = text ? (window.marked ? marked.parse(text) : text) : '<p class="text-secondary">Predictive Auto-ML was skipped for this run.</p>';
  }

  if (text) {
    if (targetValEl) {
      const targetMatch = text.match(/Target Variable[:\s]+`?([a-zA-Z0-9_\s\-]+)`?/i) || text.match(/target[:\s]+['"`]?([a-zA-Z0-9_\s\-]+)['"`]?/i);
      if (targetMatch) {
        targetValEl.textContent = targetMatch[1].trim();
      } else if (state.columns && state.columns.length) {
        targetValEl.textContent = state.columns[state.columns.length - 1];
      }
    }

    if (scoreValEl) {
      const scoreMatch = text.match(/Winning Algorithm[:\s]+`?([^`\n]+)`?/i) || text.match(/Winning Model[:\s]+`?([^`\n]+)`?/i);
      if (scoreMatch) {
        scoreValEl.textContent = scoreMatch[1].trim();
      } else {
        scoreValEl.textContent = 'Gradient Boosting / Multi-Model Benchmark';
      }
    }
  }

  if (importanceEl) {
    importanceEl.innerHTML = '';
    const parsedFeatures = [];

    if (text) {
      // Parse patterns like: - **FeatureName**: `42.5%` relative influence
      const featureMatches = [...text.matchAll(/-\s+\*\*([^*]+)\*\*:\s+`([0-9.]+)%`/g)];
      featureMatches.forEach(m => {
        parsedFeatures.push({ name: m[1].trim(), pct: parseFloat(m[2]) });
      });
    }

    const numCols = (state.columns || []).slice(0, 5);
    const featuresToRender = parsedFeatures.length ? parsedFeatures : numCols.map((c, i) => ({
      name: c,
      pct: [42, 28, 15, 10, 5][i] || 8
    }));

    featuresToRender.forEach(item => {
      const row = document.createElement('div');
      row.className = 'importance-item';
      row.innerHTML = `
        <div class="importance-header">
          <span>${escHtml(item.name)}</span>
          <span style="color: var(--cyan); font-weight: 700;">${item.pct}% Importance Weight</span>
        </div>
        <div class="importance-track">
          <div class="importance-fill" style="width: ${Math.min(100, Math.max(5, item.pct))}%;"></div>
        </div>
      `;
      importanceEl.appendChild(row);
    });
  }
}

function renderAnomaly(text) {
  const container = $('anomalyAgentText');
  const statusText = $('anomalyStatusText');
  if (container) {
    container.innerHTML = text ? (window.marked ? marked.parse(text) : text) : '<p class="text-secondary">Anomaly Risk Audit was skipped for this run.</p>';
  }
  if (text && statusText) {
    if (text.includes('No extreme statistical outliers')) {
      statusText.textContent = '✅ Low Risk Profile: No severe statistical outliers detected across numeric columns.';
    } else {
      statusText.textContent = '⚠️ Risk Notice: Statistical outliers and extreme values detected. Review mitigation advisory below.';
    }
  }
}

function renderTrend(text) {
  const container = $('trendAgentText');
  const dirEl = $('trendDirectionVal');
  const timeEl = $('trendTimeCol');

  if (container) {
    container.innerHTML = text ? (window.marked ? marked.parse(text) : text) : '<p class="text-secondary">Trend Forecast Analyst was skipped for this run.</p>';
  }

  if (text && dirEl) {
    if (text.includes('Decreasing') || text.includes('📉')) {
      dirEl.textContent = '📉 Contraction Trajectory';
      dirEl.style.color = '#ef4444';
    } else if (text.includes('Increasing') || text.includes('📈')) {
      dirEl.textContent = '📈 Growth Trajectory';
      dirEl.style.color = '#34d399';
    } else {
      dirEl.textContent = '➡️ Steady Momentum';
      dirEl.style.color = '#38bdf8';
    }
  }

  if (text && timeEl) {
    const timeMatch = text.match(/Temporal Column Detected[:\s]+`?([a-zA-Z0-9_\s\-]+)`?/i);
    if (timeMatch) {
      timeEl.textContent = timeMatch[1].trim();
    } else {
      timeEl.textContent = 'Sequence Order';
    }
  }
}

// ── Stats row ────────────────────────────────────────────────────────────────
function renderStats(data) {
  const stats = [
    { val: (data.rows_count || 0).toLocaleString(), lbl: 'Total Records', color: 'var(--violet)' },
    { val: data.cols_count || 0, lbl: 'Total Columns', color: 'var(--cyan)' },
    { val: data.numeric_count || 0, lbl: 'Numeric Fields', color: 'var(--emerald)' },
    { val: data.cat_count || 0, lbl: 'Categorical Fields', color: 'var(--amber)' },
    { val: (data.plotly_charts || []).length, lbl: 'Interactive Charts', color: 'var(--rose)' },
  ];
  els.statsRow.innerHTML = stats.map(s => `
    <div class="stat-card" style="--accent:${s.color}">
      <div class="stat-val">${s.val}</div>
      <div class="stat-lbl">${s.lbl}</div>
      <div class="stat-accent-bar"></div>
    </div>
  `).join('');
}

// ── Data Preview (Interactive with Sorting & Filter) ─────────────────────────
state.sortCol = null;
state.sortDir = 'asc';
state.searchQuery = '';
state.rawPreviewRows = [];

function getColumnType(rows, col) {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const val = rows[i]?.[col];
    if (val === null || val === undefined || val === '') continue;
    if (!isNaN(Number(val))) return 'num';
    if (!isNaN(Date.parse(val)) && String(val).length > 6) return 'date';
  }
  return 'txt';
}

function renderPreviewTableCore() {
  const container = document.getElementById('previewTable') || els.previewTable;
  if (!container) return;

  let rows = [...(state.rawPreviewRows || [])];
  if (!rows.length) {
    container.innerHTML = '<p style="color:var(--text-muted);padding:16px">No preview data.</p>';
    const countTag = document.getElementById('previewTableRowCount');
    if (countTag) countTag.textContent = 'Rows: 0';
    return;
  }

  // Apply Filter Search
  if (state.searchQuery) {
    const q = state.searchQuery.toLowerCase();
    rows = rows.filter(row =>
      Object.values(row).some(v => String(v ?? '').toLowerCase().includes(q))
    );
  }

  // Apply Sorting
  if (state.sortCol) {
    const col = state.sortCol;
    const dir = state.sortDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const valA = a[col] ?? '';
      const valB = b[col] ?? '';
      const numA = Number(valA);
      const numB = Number(valB);
      if (!isNaN(numA) && !isNaN(numB)) {
        return (numA - numB) * dir;
      }
      return String(valA).localeCompare(String(valB)) * dir;
    });
  }

  const cols = state.columns || Object.keys(rows[0] || {});
  
  // Render Headers with Sort Indicators & Badges
  const thead = `<thead><tr>${cols.map(c => {
    const type = getColumnType(state.rawPreviewRows, c);
    const isSorted = state.sortCol === c;
    const arrow = isSorted ? (state.sortDir === 'asc' ? ' ▲' : ' ▼') : '';
    const badgeLabel = type === 'num' ? 'NUM' : type === 'date' ? 'DATE' : 'TXT';
    return `<th class="sortable-header" data-col="${c}" title="Click to sort by ${c}">
      ${c} <span class="col-type-badge ${type}">${badgeLabel}</span><span style="color:#ff6b6e;font-size:0.75rem;">${arrow}</span>
    </th>`;
  }).join('')}</tr></thead>`;

  const tbody = `<tbody>${rows.map(row =>
    `<tr>${cols.map(c => `<td title="${row[c] ?? ''}">${row[c] ?? ''}</td>`).join('')}</tr>`
  ).join('')}</tbody>`;

  container.innerHTML = `<table class="data-table">${thead}${tbody}</table>`;

  // Update row count tag
  const countTag = document.getElementById('previewTableRowCount');
  if (countTag) {
    const totalRecs = state.totalDatasetRows || (state.results && state.results.rows_count) || (state.activeProject && state.activeProject.rows_count) || state.rawPreviewRows.length;
    if (totalRecs > rows.length) {
      countTag.innerHTML = `Showing first <strong>${rows.length}</strong> preview rows of <strong>${totalRecs.toLocaleString()}</strong> total dataset records`;
    } else {
      countTag.innerHTML = `Showing all <strong>${rows.length}</strong> dataset records`;
    }
  }

  // Attach header click sort listeners
  container.querySelectorAll('th.sortable-header').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.getAttribute('data-col');
      if (state.sortCol === col) {
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sortCol = col;
        state.sortDir = 'asc';
      }
      renderPreviewTableCore();
    });
  });
}

function renderPreview(rows) {
  state.rawPreviewRows = rows || [];
  if (rows && rows.length) {
    state.columns = Object.keys(rows[0]);
  }
  renderPreviewTableCore();
}

// ── Cleaning ─────────────────────────────────────────────────────────────────
function renderCleaning(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) {
    els.cleaningContent.innerHTML = '<p style="color:var(--text-muted)">No cleaning operations recorded.</p>';
    return;
  }
  els.cleaningContent.innerHTML = lines.map(l =>
    `<div class="cleaning-item">
      <div class="cleaning-check" style="display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 50%; background: rgba(16,185,129,0.1); border: 1px solid rgba(16,185,129,0.2);"><i data-lucide="check" style="width: 12px; height: 12px; color: var(--emerald);"></i></div>
      <div class="cleaning-text" style="flex: 1;">${escHtml(l.replace(/^[-*•]\s*/, ''))}</div>
    </div>`
  ).join('');
  
  if (window.lucide) {
    lucide.createIcons();
  }
}

// ── Relations ─────────────────────────────────────────────────────────────────
function renderRelations(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  
  state.relationsList = [];
  lines.forEach(line => {
    const xMatch = line.match(/X:\s*([^|]+)/i);
    const yMatch = line.match(/Y:\s*([^|]+)/i);
    const typeMatch = line.match(/Type:\s*([^|]+)/i);
    const detailsMatch = line.match(/Details:\s*(.+)/i);
    const insightMatch = line.match(/Insight:\s*(.+)/i);

    if (xMatch && yMatch) {
      state.relationsList.push({
        xCol: xMatch[1].trim(),
        yCol: yMatch[1].trim(),
        typ: typeMatch ? typeMatch[1].trim() : 'Correlation',
        // Prefer the new plain-English Insight field; fall back to Details.
        details: (insightMatch ? insightMatch[1].trim() : (detailsMatch ? detailsMatch[1].trim() : 'Key relationship identified by analyst.'))
      });
    }
  });

  renderRelationsListUI();
}

function renderRelationsListUI() {
  const list = state.relationsList || [];
  if (!list.length) {
    els.relationsContent.innerHTML = `
      <div style="text-align: center; padding: 24px; color: var(--text-secondary); background: var(--bg-card); border-radius: var(--r-md); border: 1px dashed var(--border-mid); width: 100%;">
        <p style="margin: 0;">No schema relationships mapped yet.</p>
      </div>`;
    return;
  }

  let html = '<div class="relation-mapper-container">';
  list.forEach((rel, index) => {
    const xType = state.colTypes[rel.xCol] || 'Numeric';
    const yType = state.colTypes[rel.yCol] || 'Numeric';

    html += `
      <div class="relation-card" style="position: relative; flex: 1 1 calc(50% - 16px); min-width: 380px; box-sizing: border-box;">
        <div class="relation-node">
          <span class="relation-node-type">${escHtml(xType)}</span>
          <strong>${escHtml(rel.xCol)}</strong>
        </div>
        
        <div class="relation-connector">
          <span style="font-size: 0.8rem; font-weight: 600; color: var(--crimson, #ff252a); margin-bottom: 4px;">${escHtml(rel.typ)}</span>
          <div class="relation-line"></div>
          <div class="relation-insight-box" style="margin-top: 8px; padding: 10px 12px; background: rgba(255,37,42,0.07); border: 1px solid rgba(255,37,42,0.25); border-left: 3px solid var(--crimson, #ff252a); border-radius: var(--r-sm); font-size: 0.83rem; line-height: 1.45; color: var(--text-primary);">
            <span style="font-weight: 700; color: var(--crimson, #ff252a); font-size: 0.72rem; letter-spacing: 0.5px; text-transform: uppercase;">Business Insight</span><br/>
            ${escHtml(rel.details)}
          </div>
        </div>
        
        <div class="relation-node" style="border-color: rgba(255,37,42,0.2);">
          <span class="relation-node-type" style="color: var(--crimson, #ff252a);">${escHtml(yType)}</span>
          <strong>${escHtml(rel.yCol)}</strong>
        </div>
      </div>
    `;
  });

  html += '</div>';
  els.relationsContent.innerHTML = html;
}

function showRelationModal(index) {
  const cols = state.columns || [];
  els.relationModalXSelect.innerHTML = cols.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
  els.relationModalYSelect.innerHTML = cols.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
  
  if (index !== null && state.relationsList[index]) {
    const rel = state.relationsList[index];
    els.relationModalTitle.innerHTML = '<i data-lucide="edit" style="width: 16px; height: 16px; vertical-align: middle; margin-right: 6px;"></i> Edit Relationship Schema';
    els.relationModalXSelect.value = rel.xCol;
    els.relationModalYSelect.value = rel.yCol;
    els.relationModalTypeSelect.value = rel.typ;
    els.relationModalDetails.value = rel.details;
  } else {
    els.relationModalTitle.innerHTML = '<i data-lucide="plus" style="width: 16px; height: 16px; vertical-align: middle; margin-right: 6px;"></i> Add Custom Relationship';
    if (cols.length > 1) {
      els.relationModalXSelect.selectedIndex = 0;
      els.relationModalYSelect.selectedIndex = 1;
    }
    els.relationModalTypeSelect.value = 'Scatter Plot';
    els.relationModalDetails.value = '';
  }

  els.relationModal.classList.remove('hidden');

  els.relationModalConfirmBtn.onclick = () => {
    const relObj = {
      xCol: els.relationModalXSelect.value,
      yCol: els.relationModalYSelect.value,
      typ: els.relationModalTypeSelect.value,
      details: els.relationModalDetails.value.trim() || 'Custom correlation defined by data scientist.'
    };

    if (index !== null) {
      state.relationsList[index] = relObj;
    } else {
      state.relationsList.push(relObj);
    }
    els.relationModal.classList.add('hidden');
    renderRelationsListUI();
  };

  els.relationModalCancelBtn.onclick = () => els.relationModal.classList.add('hidden');
  els.closeRelationModalBtn.onclick = () => els.relationModal.classList.add('hidden');
}

function deleteRelationAt(index) {
  state.relationsList.splice(index, 1);
  renderRelationsListUI();
  toast('Relationship removed from schema configuration.', 'info');
}

async function saveTweakedRelations() {
  const sessionId = state.activeProject?.id || state.uploadedSession;
  if (!sessionId) { toast('No active project context.', 'error'); return; }

  const textLines = state.relationsList.map(r => 
    `- X: ${r.xCol} | Y: ${r.yCol} | Type: ${r.typ} | Details: ${r.details}`
  ).join('\n');

  try {
    const fd = new FormData();
    fd.append('relations_text', textLines);

    const res = await fetch(`/api/projects/${sessionId}/tweak-relations`, {
      method: 'POST',
      body: fd
    });

    if (res.ok) {
      toast('Schema relationships committed successfully!', 'success');
      if (state.results) {
        state.results.relations = textLines;
      }
    } else {
      toast('Failed to save schema tweaks.', 'error');
    }
  } catch (e) {
    toast('Error saving schema tweaks: ' + e.message, 'error');
  }
}

// ── Insights Markdown Formatter ──────────────────────────────────────────────
function formatInlineMarkdown(content) {
  let isBullet = false;
  let cleanContent = content;
  if (/^[-*•]\s+/.test(content)) {
    isBullet = true;
    cleanContent = content.replace(/^[-*•]\s+/, '');
  }
  
  let formatted = escHtml(cleanContent)
    .replace(/```([\s\S]*?)```/g, '<pre>$1</pre>')
    .replace(/`([^`]+)`/g, '<code style="background:var(--bg-surface);padding:1px 5px;border-radius:3px;font-family:var(--font-mono);font-size:0.85em">$1</code>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
    
  if (isBullet) {
    return `<div style="display: flex; gap: 8px; margin-left: 12px; margin-top: 4px; margin-bottom: 4px;">
              <span>•</span>
              <div>${formatted}</div>
            </div>`;
  }
  return formatted;
}

// ── Insights ─────────────────────────────────────────────────────────────────
function renderInsights(text) {
  if (!text || !text.trim() || text.toLowerCase().includes('skipped')) {
    els.insightsContent.innerHTML = '<p style="color:var(--text-muted)">No business insights generated.</p>';
    return;
  }

  // 1. Clean markdown headers and extract sections
  let cleanText = text.trim();
  let executiveTitle = "";
  let objectivesText = "";
  let statsText = "";
  let strategicText = "";
  let warningsText = "";

  // Check for top-level report title (e.g. # Executive Report: ...)
  const topTitleMatch = cleanText.match(/^#+\s*(Executive Report[^:\n]*[:\n][^\n]*)/i) || cleanText.match(/^#+\s*([^\n]+)/);
  if (topTitleMatch && (topTitleMatch[0].toLowerCase().includes('report') || topTitleMatch[0].toLowerCase().includes('analysis'))) {
    executiveTitle = topTitleMatch[1].replace(/^[#\s*]+/, '').replace(/[*_~`]/g, '').trim();
    cleanText = cleanText.replace(topTitleMatch[0], '').trim();
  }

  // Split by markdown headings (### or ## or #)
  const rawSections = cleanText.split(/\n(?=#{1,3}\s+)/);
  
  rawSections.forEach(sec => {
    const trimmed = sec.trim();
    if (!trimmed) return;
    const headerMatch = trimmed.match(/^#{1,3}\s+([^\n]+)/);
    const header = headerMatch ? headerMatch[1].trim().toLowerCase() : "";
    const content = headerMatch ? trimmed.replace(/^#{1,3}\s+[^\n]+\n?/, '').trim() : trimmed;

    if (header.includes('objective') || header.includes('goal') || header.includes('scope')) {
      objectivesText = (objectivesText ? objectivesText + "\n\n" : "") + content;
    } else if (header.includes('stat') || header.includes('metric') || header.includes('summary')) {
      statsText = (statsText ? statsText + "\n\n" : "") + content;
    } else if (header.includes('warning') || header.includes('alert') || header.includes('risk')) {
      warningsText = (warningsText ? warningsText + "\n\n" : "") + content;
    } else if (header.includes('insight') || header.includes('recommendation') || header.includes('finding') || header.includes('strategic')) {
      strategicText = (strategicText ? strategicText + "\n\n" : "") + content;
    } else {
      if (!strategicText) {
        strategicText = trimmed;
      } else {
        strategicText += "\n\n" + trimmed;
      }
    }
  });

  if (!strategicText && !objectivesText) {
    strategicText = cleanText;
  }

  let html = "";

  // 1. Executive Summary Title Banner
  if (executiveTitle) {
    html += `
      <div class="insight-header-card" style="margin-bottom: 20px; background: linear-gradient(135deg, rgba(167, 139, 250, 0.12) 0%, rgba(99, 102, 241, 0.06) 100%); border: 1px solid rgba(167, 139, 250, 0.3);">
        <div class="insight-header-title" style="color: #ffffff; font-size: 1.1rem; font-weight: 700;">
          <i data-lucide="award" style="width: 20px; height: 20px; vertical-align: middle; margin-right: 8px; color: var(--violet-light);"></i> ${escHtml(executiveTitle)}
        </div>
      </div>
    `;
  }

  // 2. Primary Objectives & Goals Banner
  if (objectivesText) {
    html += `
      <div class="insight-header-card" style="margin-bottom: 20px;">
        <div class="insight-header-title">
          <i data-lucide="target" style="width: 18px; height: 18px; vertical-align: middle; margin-right: 6px; color: var(--violet-light);"></i> Primary Objectives &amp; Scope
        </div>
        <div class="insight-header-text">${formatInsightsSubsections(objectivesText)}</div>
      </div>
    `;
  }

  // 3. Strategic Insights - Structured Cards
  if (strategicText) {
    const numberedSplit = strategicText.split(/\n(?=\s*(?:\*{0,2}\d+[.):]\*{0,2}|\b\d+\.\s+\*\*))/);
    let items = [];
    if (numberedSplit.length > 1) {
      items = numberedSplit.map(s => s.trim()).filter(Boolean);
    } else {
      items = strategicText.split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    }

    const LABEL_CFG = [
      { re: /^(?:[-*•]\s*)?(?:\*{0,2})?(?:observation|finding|pattern)[s]?(?:\*{0,2})?[:]/i,          cls: 'obs',   icon: 'search',        label: 'Observation' },
      { re: /^(?:[-*•]\s*)?(?:\*{0,2})?(?:business\s+)?implication[s]?(?:\*{0,2})?[:]/i,              cls: 'impl',  icon: 'briefcase',     label: 'Business Implication' },
      { re: /^(?:[-*•]\s*)?(?:\*{0,2})?(?:actionable\s+)?strateg(?:y|ies)(?:\*{0,2})?[:]/i,          cls: 'strat', icon: 'rocket',        label: 'Actionable Strategy' },
      { re: /^(?:[-*•]\s*)?(?:\*{0,2})?(?:recommendation|action|next\s+step)[s]?(?:\*{0,2})?[:]/i,   cls: 'strat', icon: 'check-circle',  label: 'Recommendation' },
      { re: /^(?:[-*•]\s*)?(?:\*{0,2})?(?:risk|concern|warning)[s]?(?:\*{0,2})?[:]/i,                 cls: 'impl',  icon: 'alert-triangle',label: 'Risk Vector' },
      { re: /^(?:[-*•]\s*)?(?:\*{0,2})?(?:kpi|metric|measure)[s]?(?:\*{0,2})?[:]/i,                   cls: 'obs',   icon: 'trending-up',   label: 'Key Metric' },
    ];

    let validInsightIndex = 0;

    html += items.map(item => {
      const rawLines = item.split('\n').map(p => p.trim()).filter(Boolean);
      if (rawLines.length === 0) return '';

      // Skip lines that are just markdown separators or section headers
      if (rawLines.length === 1 && (rawLines[0].startsWith('---') || rawLines[0].startsWith('###') || rawLines[0].toLowerCase() === 'objectives')) {
        return '';
      }

      validInsightIndex++;

      // Extract title from first line
      let title = "";
      let startIndex = 0;
      const firstLine = rawLines[0].replace(/^\s*(?:\*{0,2}\d+[.):]\*{0,2}|#{1,3})\s*/, '').trim();

      const isFirstLineLabel = LABEL_CFG.some(cfg => cfg.re.test(firstLine));
      if (!isFirstLineLabel && firstLine.length > 3) {
        title = firstLine.replace(/[*_~`#]/g, '').trim();
        startIndex = 1;
      }

      const bodyLines = rawLines.slice(startIndex);
      const sectionHtml = bodyLines.map(p => {
        for (const cfg of LABEL_CFG) {
          if (cfg.re.test(p)) {
            const body = p.replace(cfg.re, '').replace(/[*_~`]/g, ' ').trim();
            return `<div class="insight-section" style="margin-top: 10px;">
              <div class="insight-section-label ${cfg.cls}"><i data-lucide="${cfg.icon}" style="width: 14px; height: 14px; vertical-align: middle; margin-right: 4px;"></i> ${cfg.label}</div>
              <div class="insight-section-text" style="font-size: 0.9rem; line-height: 1.6; color: #e4e4e7;">${formatInlineMarkdown(body || p)}</div>
            </div>`;
          }
        }
        if (/^[-*•]/.test(p)) {
          return `<div class="insight-bullet" style="margin-top: 6px; font-size: 0.88rem; line-height: 1.5;">${formatInlineMarkdown(p)}</div>`;
        }
        return `<div class="insight-section-text" style="margin-top: 6px; font-size: 0.88rem; line-height: 1.5; color: #d4d4d8;">${formatInlineMarkdown(p)}</div>`;
      }).join('');

      return `
        <div class="insight-card" style="margin-bottom: 18px; padding: 20px; background: var(--bg-card); border: 1px solid var(--border-mid); border-radius: var(--r-lg);">
          <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 12px; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 10px;">
            <div class="insight-num-pill" style="width: 28px; height: 28px; border-radius: 50%; background: rgba(167, 139, 250, 0.15); color: var(--violet-light); display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 0.85rem;">${validInsightIndex}</div>
            <strong style="color: #ffffff; font-size: 1rem; font-weight: 700; letter-spacing: -0.01em;">${escHtml(title || `Strategic Takeaway #${validInsightIndex}`)}</strong>
          </div>
          <div class="insight-body">${sectionHtml || formatInlineMarkdown(item)}</div>
        </div>
      `;
    }).join('');
  }

  // 4. Warnings & Alerts
  if (warningsText && !warningsText.toLowerCase().includes('no warnings') && !warningsText.toLowerCase().includes('none')) {
    html += `
      <div class="insight-warning-card" style="margin-top: 24px; padding: 18px; border-radius: var(--r-md); background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.3);">
        <div class="insight-warning-card-icon"><i data-lucide="alert-triangle" style="width: 24px; height: 24px; color: #ef4444;"></i></div>
        <div class="insight-warning-card-body">
          <div class="insight-warning-card-title" style="color: #ef4444; font-weight: 700; font-size: 0.98rem; margin-bottom: 6px;">Business Risks &amp; Data Alerts</div>
          <div class="insight-warning-card-text" style="color: #fca5a5; font-size: 0.86rem; line-height: 1.6;">${formatInsightsSubsections(warningsText)}</div>
        </div>
      </div>
    `;
  }

  els.insightsContent.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function formatInsightsSubsections(text) {
  return text.split('\n').map(line => {
    const trimmed = line.trim();
    if (trimmed.startsWith('-') || trimmed.startsWith('*')) {
      return `<div style="margin-left: 12px; margin-top: 4px; display: flex; gap: 6px;">
        <span>•</span>
        <span>${formatInlineMarkdown(trimmed.replace(/^[-*•]\s*/, ''))}</span>
      </div>`;
    }
    return `<p style="margin-top: 4px; margin-bottom: 4px;">${formatInlineMarkdown(trimmed)}</p>`;
  }).join('');
}

// ── Charts (Enhanced with Theme Switcher & High-Res Zoom) ────────────────────
function renderCharts(plotlyCharts, pngCharts, sessionId) {
  els.plotlyChartsWrap.innerHTML = '';

  if (plotlyCharts.length) {
    plotlyCharts.forEach((chart, idx) => {
      const card = document.createElement('div');
      card.className = 'chart-card';

      const typeLabel = chart.fig_json?.data?.[0]?.type || 'chart';
      card.innerHTML = `
        <div class="chart-card-header">
          <div class="chart-card-title">${escHtml(chart.title)}</div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <select class="chart-theme-select chart-card-action-btn" data-index="${idx}" style="cursor: pointer;">
              <option value="dark">🌙 Dark Obsidian</option>
              <option value="neon">⚡ Electric Neon</option>
              <option value="light">☀️ Clean Light</option>
            </select>
            <button class="zoom-plotly-btn chart-card-action-btn" data-index="${idx}" style="cursor: pointer; display: flex; align-items: center; gap: 4px;">🔍 Inspect</button>
            <button class="download-plotly-btn chart-card-action-btn" data-index="${idx}" style="cursor: pointer; display: flex; align-items: center; gap: 4px;"><i data-lucide="download" style="width: 12px; height: 12px;"></i> Download</button>
            <div class="chart-card-type">${typeLabel}</div>
          </div>
        </div>
        <div class="chart-card-body">
          <div id="plotly_chart_${idx}" style="width:100%;height:380px;"></div>
        </div>`;
      els.plotlyChartsWrap.appendChild(card);

      try {
        const figData   = chart.fig_json.data   || [];
        const figLayout = chart.fig_json.layout || {};
        // Force dark theme default
        figLayout.paper_bgcolor = 'rgba(9,9,11,0)';
        figLayout.plot_bgcolor  = 'rgba(15,23,42,0.4)';
        figLayout.font          = { color: '#e2e8f0', family: 'Inter, sans-serif' };
        figLayout.margin        = figLayout.margin || { l:50, r:20, t:50, b:50 };

        Plotly.newPlot(`plotly_chart_${idx}`, figData, figLayout, {
          responsive: true,
          displayModeBar: true,
          modeBarButtonsToRemove: ['toImage','sendDataToCloud'],
          displaylogo: false,
        });

        // Theme Switcher Handler
        const themeSelect = card.querySelector('.chart-theme-select');
        if (themeSelect) {
          themeSelect.addEventListener('change', () => {
            const theme = themeSelect.value;
            const gd = document.getElementById(`plotly_chart_${idx}`);
            if (!gd) return;
            const bg = theme === 'neon' ? '#0a0a14' : theme === 'light' ? '#ffffff' : 'rgba(9,9,11,0)';
            const plotBg = theme === 'neon' ? 'rgba(255,37,42,0.06)' : theme === 'light' ? '#f8fafc' : 'rgba(15,23,42,0.4)';
            const fontColor = theme === 'light' ? '#0f172a' : '#e2e8f0';
            Plotly.relayout(gd, {
              paper_bgcolor: bg,
              plot_bgcolor: plotBg,
              font: { color: fontColor, family: 'Inter, sans-serif' }
            });
          });
        }

        // Zoom Inspect Handler
        const zoomBtn = card.querySelector('.zoom-plotly-btn');
        if (zoomBtn) {
          zoomBtn.addEventListener('click', () => {
            const zoomModal = document.getElementById('chartZoomModal');
            const zoomBody = document.getElementById('zoomChartBody');
            const zoomTitle = document.getElementById('zoomChartTitle');
            if (!zoomModal || !zoomBody) return;

            if (zoomTitle) zoomTitle.textContent = chart.title || 'Chart Inspector';
            zoomModal.classList.remove('hidden');

            const zData = JSON.parse(JSON.stringify(chart.fig_json.data || []));
            const zLayout = JSON.parse(JSON.stringify(chart.fig_json.layout || {}));
            delete zLayout.width;
            zLayout.autosize = true;
            zLayout.paper_bgcolor = '#111115';
            zLayout.plot_bgcolor = 'rgba(255,255,255,0.02)';
            zLayout.font = { color: '#ffffff', family: 'Inter, sans-serif' };
            zLayout.height = 620;
            zLayout.margin = zLayout.margin || { l: 60, r: 40, t: 60, b: 60 };

            Plotly.newPlot('zoomChartBody', zData, zLayout, {
              responsive: true,
              displayModeBar: true,
              displaylogo: false
            });

            setTimeout(() => {
              const gd = document.getElementById('zoomChartBody');
              if (gd) Plotly.Plots.resize(gd);
            }, 100);
          });
        }

        // Download Handler
        const dlBtn = card.querySelector('.download-plotly-btn');
        if (dlBtn) {
          dlBtn.addEventListener('click', () => {
            const gd = document.getElementById(`plotly_chart_${idx}`);
            if (gd) {
              Plotly.downloadImage(gd, {
                format: 'png',
                width: 1200,
                height: 700,
                filename: (chart.title || 'plotly_chart').replace(/[^a-z0-9]/gi, '_')
              });
            }
          });
        }
      } catch (e) {
        card.querySelector('.chart-card-body').innerHTML = `<p style="color:var(--rose);padding:16px;">Failed to render chart: ${escHtml(String(e))}</p>`;
      }
    });
  } else {
    els.plotlyChartsWrap.innerHTML =
      '<p style="color:var(--text-muted);padding:8px 0">No interactive charts available. Run with Relationship Analysis enabled.</p>';
  }

  // PNG charts — masonry-style grid with error fallback
  if (pngCharts.length) {
    els.pngChartsWrap.classList.remove('hidden');
    els.pngCharts.innerHTML = pngCharts.map((name, idx) => {
      const title = name.replace(/\.png$/i, '')
        .replace(/_/g, ' ')
        .replace(/\brelation\b/g, '')
        .replace(/^[a-z]/, c => c.toUpperCase())
        .trim();
      const chartUrl = `/api/charts/${sessionId}/${encodeURIComponent(name)}`;
      return `
        <div class="chart-card png-chart-card">
          <div class="chart-card-header">
            <div class="chart-card-title">${escHtml(title)}</div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <a href="${chartUrl}" download="${escHtml(name)}" class="btn-xs" style="cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border: 1px solid var(--border-mid); background: var(--bg-surface); border-radius: var(--r-sm); color: var(--text-secondary);"><i data-lucide="download" style="width: 12px; height: 12px;"></i> Download</a>
              <div class="chart-card-type">agent chart</div>
            </div>
          </div>
          <div class="chart-card-body png-chart-body">
            <img
              src="${chartUrl}"
              alt="${escHtml(title)}"
              class="png-chart-img"
              loading="lazy"
              onerror="this.parentNode.innerHTML='<div class=\'chart-img-error\'>Chart not available yet — rerun analysis to generate.</div>'"
            />
          </div>
        </div>`;
    }).join('');
  } else {
    els.pngChartsWrap.classList.add('hidden');
  }

  if (window.lucide) {
    lucide.createIcons();
  }
}

// ── Viz code ─────────────────────────────────────────────────────────────────
function renderVizCode(code) {
  els.vizCodeDetails.classList.add('hidden');
  if (code && code.trim()) {
    els.vizCodeBlock.textContent = code;
  }
}

// ── Export ────────────────────────────────────────────────────────────────────
function setupExport(sessionId) {
  const exportPdf = () => {
    window.location = `/api/export-pdf?session_id=${sessionId}`;
  };
  const exportZip = () => {
    window.location = `/api/projects/${sessionId}/export-zip`;
  };
  const downloadCsv = () => {
    window.location = `/api/projects/${sessionId}/download-csv`;
  };
  const reRun = () => {
    state.uploadedSession = sessionId;
    state.uploadedFile = { name: state.activeProject?.filename || 'dataset.csv' };
    openConfigModal();
  };
  const exportNotebook = () => {
    window.location = `/api/export-notebook?session_id=${sessionId}`;
  };
  const exportPptx = (theme = 'dark') => {
    toast('Generating PowerPoint slide deck...', 'info');
    window.location = `/api/projects/${sessionId}/export-pptx?theme=${theme}`;
  };

  const shareSlack = async () => {
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        const cfg = await res.json();
        const url = (cfg.SLACK_WEBHOOK_URL || '').trim();
        if (!url || !(url.startsWith('http://') || url.startsWith('https://'))) {
          toast('No active Slack Webhook URL configured. Please configure your Slack Incoming Webhook in Settings > Integrations.', 'error');
          return;
        }
        toast('Sharing report to Slack...', 'info');
        const fd = new FormData();
        fd.append('session_id', sessionId);
        fd.append('webhook_url', url);
        const postRes = await fetch('/api/share/slack', { method: 'POST', body: fd });
        if (postRes.ok) {
          toast('Report shared to Slack successfully!', 'success');
        } else {
          const detail = (await postRes.json()).detail || 'Failed';
          toast('Slack share failed: ' + detail, 'error');
        }
      }
    } catch (err) {
      toast('Slack share failed: ' + err.message, 'error');
    }
  };

  const shareDiscord = async () => {
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        const cfg = await res.json();
        let url = (cfg.DISCORD_WEBHOOK_URL || '').trim();
        if (cfg.DISCORD_SEPARATE_CHANNELS) {
          url = (cfg.DISCORD_INSIGHTS_URL || cfg.DISCORD_WEBHOOK_URL || '').trim();
        }
        if (!url || !(url.startsWith('http://') || url.startsWith('https://'))) {
          toast('No active Discord Webhook URL configured. Please configure your Discord Webhook in Settings > Integrations.', 'error');
          return;
        }
        toast('Sharing report to Discord...', 'info');
        const fd = new FormData();
        fd.append('session_id', sessionId);
        fd.append('webhook_url', url);
        const postRes = await fetch('/api/share/discord', { method: 'POST', body: fd });
        if (postRes.ok) {
          toast('Report shared to Discord successfully!', 'success');
        } else {
          const detail = (await postRes.json()).detail || 'Failed';
          toast('Discord share failed: ' + detail, 'error');
        }
      }
    } catch (err) {
      toast('Discord share failed: ' + err.message, 'error');
    }
  };

  const openEmailModal = async () => {
    const select = document.getElementById('emailShareSmtpSelect');
    if (select) {
      select.innerHTML = '';
      try {
        const res = await fetch('/api/config');
        if (res.ok) {
          const cfg = await res.json();
          const accounts = cfg.SMTP_ACCOUNTS || [];
          if (accounts.length === 0) {
            toast('Please configure SMTP accounts in Settings first.', 'error');
            return;
          }
          accounts.forEach(acc => {
            const opt = document.createElement('option');
            opt.value = acc.id;
            opt.textContent = `${acc.name || 'SMTP'} (${acc.smtp_user})`;
            select.appendChild(opt);
          });
        }
      } catch (err) {
        toast('Failed to load SMTP accounts: ' + err.message, 'error');
        return;
      }
    }
    
    const subjectInput = document.getElementById('emailShareSubjectInput');
    if (subjectInput && state.activeProject) {
      subjectInput.value = state.activeProject.name || '';
    }
    
    document.getElementById('emailShareRecipientInput').value = '';
    document.getElementById('emailShareModal').classList.remove('hidden');
  };

  els.exportPdfBtn.onclick = exportPdf;
  if (els.sidebarExportPdfBtn) els.sidebarExportPdfBtn.onclick = exportPdf;
  if (els.sidebarExportPptxBtn) els.sidebarExportPptxBtn.onclick = () => exportPptx('dark');

  if (els.exportZipBtn) els.exportZipBtn.onclick = exportZip;
  if (els.sidebarExportZipBtn) els.sidebarExportZipBtn.onclick = exportZip;

  els.downloadCsvBtn.onclick = downloadCsv;
  if (els.sidebarDownloadCsvBtn) els.sidebarDownloadCsvBtn.onclick = downloadCsv;

  els.reRunBtn.onclick = reRun;
  if (els.sidebarReRunBtn) els.sidebarReRunBtn.onclick = reRun;

  const exportNotebookBtn = document.getElementById('sidebarExportNotebookBtn');
  if (exportNotebookBtn) exportNotebookBtn.onclick = exportNotebook;

  if (els.sidebarShareSlackBtn) els.sidebarShareSlackBtn.onclick = shareSlack;
  if (document.getElementById('shareSlackBtn')) document.getElementById('shareSlackBtn').onclick = shareSlack;

  if (els.sidebarShareDiscordBtn) els.sidebarShareDiscordBtn.onclick = shareDiscord;
  if (document.getElementById('shareDiscordBtn')) document.getElementById('shareDiscordBtn').onclick = shareDiscord;

  if (els.sidebarEmailReportBtn) els.sidebarEmailReportBtn.onclick = openEmailModal;
  if (document.getElementById('emailReportBtn')) document.getElementById('emailReportBtn').onclick = openEmailModal;
}

// ────────────────────────────────────────────────────────────────────────────
// Tabs
// ────────────────────────────────────────────────────────────────────────────
function activateTab(name) {
  els.tabBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.tab === name));
  els.tabPanels.forEach(panel => panel.classList.toggle('active', panel.id === `panel-${name}`));
  if (name === 'charts') {
    setTimeout(() => {
      const chartElements = document.querySelectorAll('[id^="plotly_chart_"]');
      chartElements.forEach(el => Plotly.Plots?.resize?.(el));
    }, 100);
  }
}
els.tabBtns.forEach(btn => {
  btn.addEventListener('click', () => activateTab(btn.dataset.tab));
});

// Debounced Window Resize Plotly Listener
let resizeTimeout = null;
window.addEventListener('resize', () => {
  if (resizeTimeout) clearTimeout(resizeTimeout);
  resizeTimeout = setTimeout(() => {
    const activeTabBtn = document.querySelector('.tab-btn.active');
    if (activeTabBtn && activeTabBtn.dataset.tab === 'charts') {
      const chartElements = document.querySelectorAll('[id^="plotly_chart_"]');
      chartElements.forEach(el => Plotly.Plots?.resize?.(el));
    }
  }, 200);
});

// ────────────────────────────────────────────────────────────────────────────
// AI Copilot Chat + /column picker
// ────────────────────────────────────────────────────────────────────────────
async function loadChatHistoryFromBackend(sessionId) {
  if (!sessionId) return;
  try {
    const res = await fetch(`/api/chat-history?session_id=${sessionId}`);
    if (res.ok) {
      const data = await res.json();
      state.chatHistory = data.messages || [];
      renderChatHistory();
    }
  } catch (e) {
    console.error('Failed to load chat history:', e);
  }
}

async function saveChatHistoryToBackend(sessionId) {
  if (!sessionId || !state.chatHistory) return;
  try {
    const fd = new FormData();
    fd.append('session_id', sessionId);
    fd.append('messages_json', JSON.stringify(state.chatHistory));
    await fetch('/api/chat-history', { method: 'POST', body: fd });
  } catch (e) {
    console.error('Failed to save chat history:', e);
  }
}

function renderChatHistory() {
  if (!els.chatMessages) return;
  els.chatMessages.innerHTML = '';
  if (!state.chatHistory || !state.chatHistory.length) {
    resetChat();
    return;
  }
  const historyCopy = [...state.chatHistory];
  state.chatHistory = [];
  historyCopy.forEach(msg => {
    appendChatMsg(msg.role, msg.content, msg.plot_url || null, false);
  });
}

function resetChat() {
  state.chatHistory = [];
  if (els.chatMessages) els.chatMessages.innerHTML = '';
  appendChatMsg('assistant', `Hi! I'm your Crew Chat assistant. Ask me anything about your dataset — aggregations, trends, plots, or specific columns.\n\nType **/** to insert a column name directly.`, null, false);
}

function appendChatMsg(role, content, plotUrl = null, saveToBackend = true) {
  const cleanedContent = removeFilePathInfo(content);
  const msgIdx = state.chatHistory.length;
  state.chatHistory.push({ role, content: cleanedContent, plot_url: plotUrl });

  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;
  
  const checkHtml = `
    <div class="chat-select-wrap">
      <input type="checkbox" class="chat-select-check" data-idx="${msgIdx}" />
    </div>
  `;

  const avatar = role === 'user' 
    ? '<i data-lucide="user" style="width: 18px; height: 18px;"></i>' 
    : '<img src="/assets/chat_logo.png" style="width: 30px; height: 30px; object-fit: contain;" />';

  let formatted = '';
  // Try to use marked.js, fallback if CDN fails
  if (typeof marked !== 'undefined') {
    formatted = marked.parse(cleanedContent);
  } else {
    formatted = escHtml(cleanedContent)
      .replace(/```([\s\S]*?)```/g, '<pre>$1</pre>')
      .replace(/`([^`]+)`/g, '<code style="background:var(--bg-surface);padding:1px 5px;border-radius:3px;font-family:var(--font-mono);font-size:0.85em">$1</code>')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\n/g, '<br>');
  }

  div.innerHTML = `
    ${checkHtml}
    <div class="chat-avatar" style="overflow: hidden; display: flex; align-items: center; justify-content: center;">${avatar}</div>
    <div class="chat-bubble markdown-body" style="position: relative;">
      ${formatted}
      ${plotUrl ? `
        <div class="chat-chart-card" style="margin-top: 12px; position: relative; border-radius: 12px; overflow: hidden; border: 1px solid var(--border-low); background: rgba(0,0,0,0.2);">
          <img src="${plotUrl}" alt="Generated Visualization" style="width: 100%; display: block; border-radius: 12px;" />
          <div class="chat-chart-actions" style="position: absolute; bottom: 8px; right: 8px; background: rgba(18, 18, 22, 0.85); padding: 4px 8px; border-radius: 8px; backdrop-filter: blur(8px); border: 1px solid var(--border-low);">
            <a href="${plotUrl}" download class="btn-xs btn-secondary" style="font-size: 0.72rem; display: flex; align-items: center; gap: 4px; text-decoration: none;">
              <i data-lucide="download" style="width: 11px; height: 11px;"></i> Download PNG
            </a>
          </div>
        </div>
      ` : ''}
    </div>`;
  els.chatMessages.appendChild(div);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;

  if (window.lucide) {
    lucide.createIcons({ attrs: { class: 'icon-svg' } });
  }

  const chk = div.querySelector('.chat-select-check');
  if (chk) chk.addEventListener('change', updateExportChatPdfBtnVisibility);

  const sessionId = state.activeProject?.id || state.uploadedSession;
  if (saveToBackend && sessionId) {
    saveChatHistoryToBackend(sessionId);
  }
}

function showTypingIndicator() {
  removeTypingIndicator(); // Clear any existing indicators first to prevent stacking
  const div = document.createElement('div');
  div.className = 'chat-msg assistant typing-indicator';
  div.id = 'typingIndicator';
  div.innerHTML = `
    <div class="chat-select-wrap" style="visibility: hidden;">
      <input type="checkbox" class="chat-select-check" />
    </div>
    <div class="chat-avatar" style="overflow: hidden; display: flex; align-items: center; justify-content: center;"><img src="/assets/chat_logo.png" style="width: 22px; height: 22px; object-fit: contain; border-radius: 50%;" /></div>
    <div class="chat-bubble" style="color:var(--text-muted)">
      <span style="animation:pulse 1.2s infinite;display:inline-block">Analysing</span>…
    </div>`;
  els.chatMessages.appendChild(div);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;

  if (window.lucide) {
    lucide.createIcons({ attrs: { class: 'icon-svg' } });
  }
}

async function executeSqlWorkbench(sql, sessionId) {
  if (!sql || !sql.trim()) return;
  toast('Running SQL query on dataset...', 'info');
  try {
    const fd = new FormData();
    fd.append('session_id', sessionId);
    fd.append('query', sql.trim());

    const res = await fetch('/api/query-sql', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok || data.status === 'error') {
      toast('SQL Query error: ' + (data.detail || data.message || 'Execution failed'), 'error');
      return;
    }

    if (els.chatArtifactCanvas && els.artifactCanvasBody) {
      els.chatArtifactCanvas.classList.remove('hidden');
      let tableHtml = `<div style="font-size: 0.78rem; font-weight: 700; color: var(--emerald); margin-bottom: 6px;">✓ SQL Query Results (${data.row_count || 0} rows)</div>`;
      if (data.rows && data.rows.length) {
        const cols = Object.keys(data.rows[0]);
        tableHtml += `
          <div style="overflow-x: auto; max-height: 320px; border: 1px solid var(--border-mid); border-radius: var(--r-sm);">
            <table class="preview-table" style="width: 100%; font-size: 0.75rem;">
              <thead>
                <tr>${cols.map(c => `<th>${escHtml(c)}</th>`).join('')}</tr>
              </thead>
              <tbody>
                ${data.rows.map(r => `<tr>${cols.map(c => `<td>${escHtml(r[c])}</td>`).join('')}</tr>`).join('')}
              </tbody>
            </table>
          </div>
        `;
      } else {
        tableHtml += `<div style="font-size: 0.8rem; color: var(--text-muted);">Query executed successfully (0 rows returned).</div>`;
      }
      els.artifactCanvasBody.innerHTML = tableHtml;
    }
    toast('SQL Query executed successfully!', 'success');
  } catch (err) {
    toast('Failed to execute SQL: ' + err.message, 'error');
  }
}

function renderArtifactCanvasChart(plotUrl) {
  if (els.chatArtifactCanvas && els.artifactCanvasBody) {
    els.chatArtifactCanvas.classList.remove('hidden');
    els.artifactCanvasBody.innerHTML = `
      <div style="font-size: 0.78rem; font-weight: 700; color: var(--violet-light); margin-bottom: 8px;">📊 Active Generated Visualization</div>
      <img src="${plotUrl}" style="width: 100%; border-radius: 8px; border: 1px solid var(--border-mid); box-shadow: var(--shadow-sm);" />
      <a href="${plotUrl}" download class="btn-secondary btn-xs" style="margin-top: 8px; display: inline-flex; align-items: center; gap: 4px; font-size: 0.75rem; text-decoration: none;">
        <i data-lucide="download" style="width: 12px; height: 12px;"></i> Download High-Res PNG
      </a>
    `;
    if (window.lucide) lucide.createIcons({ attrs: { class: 'icon-svg' } });
  }
}

function exportChatMarkdown() {
  const history = state.chatHistory || [];
  if (!history.length) {
    toast('No conversation history to export.', 'warning');
    return;
  }
  let md = `# Crewlyze AI Chat Session Export\n\n`;
  md += `*Generated on ${new Date().toLocaleString()}*\n\n---\n\n`;
  history.forEach(m => {
    const role = m.role === 'user' ? '👤 User' : '🤖 Crewlyze AI Copilot';
    md += `### ${role}\n\n${m.content}\n\n---\n\n`;
  });
  const blob = new Blob([md], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `chat_export_${Date.now()}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('Chat exported as Markdown successfully!', 'success');
}

async function sendChat() {
  const query = els.chatInput.value.trim();
  if (!query) return;

  const sessionId = state.activeProject?.id || state.uploadedSession;
  if (!sessionId) { toast('No active session. Run an analysis first.', 'warning'); return; }

  const provider = els.llmProvider.value;
  const apiKey = getSavedKey(provider);

  if (provider !== 'ollama' && !apiKey) {
    toast('No API key set. Go to settings to add your key.', 'warning');
    return;
  }

  els.chatInput.value = '';
  hideColumnPicker();

  if (!state.chatHistory) state.chatHistory = [];
  state.chatHistory.push({ role: 'user', content: query });
  appendChatMsg('user', query);

  const msgIdx = state.chatHistory.length;
  const div = document.createElement('div');
  div.className = 'chat-msg assistant';

  const avatar = '<img src="/assets/chat_logo.png" style="width: 30px; height: 30px; object-fit: contain;" />';
  div.innerHTML = `
    <div class="chat-select-wrap"><input type="checkbox" class="chat-select-check" data-idx="${msgIdx}" /></div>
    <div class="chat-avatar" style="overflow: hidden; display: flex; align-items: center; justify-content: center;">${avatar}</div>
    <div class="chat-bubble markdown-body" style="position: relative;">
      <div class="reasoning-badge"><span class="reasoning-text">Thinking...</span></div>
      <div class="chat-text-content typing-cursor"></div>
      <div class="chat-sql-container"></div>
      <div class="chat-suggestions-container"></div>
    </div>
  `;
  els.chatMessages.appendChild(div);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  if (window.lucide) lucide.createIcons({ attrs: { class: 'icon-svg' } });

  const reasoningTextEl = div.querySelector('.reasoning-text');
  const reasoningBadgeEl = div.querySelector('.reasoning-badge');
  const chatTextEl = div.querySelector('.chat-text-content');
  const sqlContainerEl = div.querySelector('.chat-sql-container');
  const suggestionsContainerEl = div.querySelector('.chat-suggestions-container');

  let accumulatedText = '';
  let activePlotUrl = null;

  const fd = new FormData();
  fd.append('session_id', sessionId);
  fd.append('query', query);
  fd.append('provider', provider);
  fd.append('model', els.llmModel.value === '__custom__' ? '' : els.llmModel.value);
  fd.append('api_key', apiKey);

  try {
    const res = await fetch('/api/copilot/stream', { method: 'POST', body: fd });
    if (!res.ok) throw new Error(`Server status ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const jsonStr = line.slice(6).trim();
        if (!jsonStr) continue;

        try {
          const payload = JSON.parse(jsonStr);
          if (payload.type === 'thought') {
            if (reasoningTextEl) reasoningTextEl.textContent = payload.text;
          } else if (payload.type === 'token') {
            if (reasoningBadgeEl) reasoningBadgeEl.style.display = 'none';
            accumulatedText += payload.text;
            if (typeof marked !== 'undefined') {
              chatTextEl.innerHTML = marked.parse(accumulatedText);
            } else {
              chatTextEl.textContent = accumulatedText;
            }
            els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
          } else if (payload.type === 'sql') {
            sqlContainerEl.innerHTML = `
              <div class="sql-workbench">
                <div class="sql-workbench-header">
                  <span>⚡ SQL COPILOT WORKBENCH</span>
                  <button class="btn-run-sql" data-sql="${escHtml(payload.sql)}">▶ Run SQL</button>
                </div>
                <textarea class="sql-workbench-editor" rows="2">${escHtml(payload.sql)}</textarea>
              </div>
            `;
            const btnRun = sqlContainerEl.querySelector('.btn-run-sql');
            if (btnRun) {
              btnRun.addEventListener('click', () => {
                const editedSql = sqlContainerEl.querySelector('.sql-workbench-editor').value;
                executeSqlWorkbench(editedSql, sessionId);
              });
            }
          } else if (payload.type === 'chart') {
            activePlotUrl = payload.plot_url;
            const chartHtml = `
              <div class="chat-chart-card" style="margin-top: 12px; position: relative; border-radius: 12px; overflow: hidden; border: 1px solid var(--border-low); background: rgba(0,0,0,0.2);">
                <img src="${payload.plot_url}" alt="Generated Visualization" style="width: 100%; display: block; border-radius: 12px;" />
                <div class="chat-chart-actions" style="position: absolute; bottom: 8px; right: 8px; background: rgba(18, 18, 22, 0.85); padding: 4px 8px; border-radius: 8px; backdrop-filter: blur(8px); border: 1px solid var(--border-low);">
                  <a href="${payload.plot_url}" download class="btn-xs btn-secondary" style="font-size: 0.72rem; display: flex; align-items: center; gap: 4px; text-decoration: none;">
                    <i data-lucide="download" style="width: 11px; height: 11px;"></i> Download PNG
                  </a>
                </div>
              </div>
            `;
            chatTextEl.insertAdjacentHTML('beforeend', chartHtml);
            if (window.lucide) lucide.createIcons({ attrs: { class: 'icon-svg' } });
          } else if (payload.type === 'suggestions') {
            if (payload.items && payload.items.length) {
              suggestionsContainerEl.innerHTML = `
                <div class="suggestion-chip-group">
                  ${payload.items.map(s => `<button class="suggestion-chip" data-query="${escHtml(s)}">${escHtml(s)}</button>`).join('')}
                </div>
              `;
              suggestionsContainerEl.querySelectorAll('.suggestion-chip').forEach(btn => {
                btn.addEventListener('click', () => {
                  els.chatInput.value = btn.dataset.query;
                  sendChat();
                });
              });
            }
          } else if (payload.type === 'done') {
            if (chatTextEl) chatTextEl.classList.remove('typing-cursor');
            if (reasoningBadgeEl) reasoningBadgeEl.style.display = 'none';
          }
        } catch (err) {}
      }
    }

    state.chatHistory.push({ role: 'assistant', content: accumulatedText, plot_url: activePlotUrl });
    saveChatHistoryToBackend(sessionId);

    const qLower = query.toLowerCase();
    if (qLower.includes('delete') || qLower.includes('rename') || qLower.includes('replace') || qLower.includes('drop') || qLower.includes('fix') || qLower.includes('clean') || qLower.includes('modify') || qLower.includes('update')) {
      await refreshPreviewData(sessionId);
    }
  } catch (err) {
    if (chatTextEl) chatTextEl.classList.remove('typing-cursor');
    if (reasoningBadgeEl) reasoningBadgeEl.style.display = 'none';
    chatTextEl.innerHTML = `✨ **[AI Chat Auto-Healed]** *${escHtml(err.message)}*\n\nThe session was preserved safely. Check your connection or provider settings if persistent.`;
  }
}

els.sendChatBtn.addEventListener('click', sendChat);
els.chatInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); }
});

// Quick hint chips
$$('.chat-hint-chip').forEach(chip => {
  chip.addEventListener('click', () => {
    const q = chip.dataset.query;
    if (q === 'Rename column...') {
      if (typeof window.openColumnActionModal === 'function') window.openColumnActionModal('rename');
      return;
    }
    if (q === 'Delete column...') {
      if (typeof window.openColumnActionModal === 'function') window.openColumnActionModal('delete');
      return;
    }
    els.chatInput.value = q;
    activateTab('chat');
    sendChat();
  });
});

els.clearChatBtn.addEventListener('click', resetChat);

if (els.toggleArtifactCanvasBtn) {
  els.toggleArtifactCanvasBtn.addEventListener('click', () => {
    if (els.chatArtifactCanvas) {
      els.chatArtifactCanvas.classList.toggle('hidden');
    }
  });
}
if (els.exportChatMarkdownBtn) {
  els.exportChatMarkdownBtn.addEventListener('click', exportChatMarkdown);
}
if (els.exportChatPdfBtn) {
  els.exportChatPdfBtn.addEventListener('click', exportChatPdf);
}
if (els.closeArtifactCanvasBtn) {
  els.closeArtifactCanvasBtn.addEventListener('click', () => {
    els.chatArtifactCanvas?.classList.add('hidden');
  });
}

// ── /column slash picker ─────────────────────────────────────────────────────
function showColumnPicker(filter = '') {
  const cols = state.columns.filter(c =>
    c.toLowerCase().includes(filter.toLowerCase())
  );
  const picker = els.colPickerDropdown;

  if (!cols.length) { hideColumnPicker(); return; }

  picker.innerHTML = `<div class="col-picker-header"><i data-lucide="hash" style="width: 12px; height: 12px; vertical-align: middle; margin-right: 4px;"></i> Insert Column — type to filter</div>` +
    cols.slice(0, 20).map(c => {
      const dtype = state.colTypes[c] || '';
      return `<div class="col-picker-item" data-col="${escHtml(c)}">
        ${escHtml(c)}
        ${dtype ? `<span class="col-picker-item-type">${escHtml(dtype)}</span>` : ''}
      </div>`;
    }).join('');

  picker.querySelectorAll('.col-picker-item').forEach(item => {
    item.addEventListener('click', () => {
      const col = item.dataset.col;
      const textarea = els.chatInput;
      const val = textarea.value;
      // Replace the /... part with the column name
      const slashIdx = val.lastIndexOf('/');
      textarea.value = (slashIdx >= 0 ? val.slice(0, slashIdx) : val) + `\`${col}\` `;
      hideColumnPicker();
      textarea.focus();
    });
  });

  picker.classList.remove('hidden');
}

function hideColumnPicker() {
  els.colPickerDropdown.classList.add('hidden');
}

els.chatInput.addEventListener('input', () => {
  const val = els.chatInput.value;
  const slashIdx = val.lastIndexOf('/');
  if (slashIdx >= 0 && slashIdx === val.length - 1) {
    // Just typed /
    showColumnPicker('');
  } else if (slashIdx >= 0 && slashIdx < val.length) {
    // Typing after /
    showColumnPicker(val.slice(slashIdx + 1));
  } else {
    hideColumnPicker();
  }
});

document.addEventListener('click', e => {
  if (!els.colPickerDropdown.contains(e.target) && e.target !== els.chatInput) {
    hideColumnPicker();
  }
});


// Path locations cleanup helper to avoid showing raw local paths in UI
function removeFilePathInfo(text) {
  if (!text) return '';
  let cleaned = text.replace(/(?:[a-zA-Z]:)?[\\/][a-zA-Z0-9_\-\.\s\\/]+?\.(?:png|csv|zip|json|txt|py)/gi, '[File]');
  cleaned = cleaned.replace(/Plot saved to \[File\]/gi, 'Plot generated and saved successfully.');
  cleaned = cleaned.replace(/saved to \[File\]/gi, 'saved successfully.');
  
  // Strip Auto-Healing system headers, execution output dumps, and tracebacks
  cleaned = cleaned.replace(/\[Auto-Healing system resolved a code error!\][\s\S]*?(?:Successful Execution Output:\s*(?:\(no output\)|\S+)?)/gi, '');
  cleaned = cleaned.replace(/\[Auto-Healing system installed missing package[\s\S]*?(?:Output:\s*\S*)?/gi, '');
  cleaned = cleaned.replace(/Original Error:[\s\S]*?(?=(?:Successful Execution Output|$))/gi, '');
  cleaned = cleaned.replace(/Successful Execution Output:\s*\(no output\)/gi, '');
  cleaned = cleaned.replace(/Successful Execution Output:/gi, '');
  
  cleaned = cleaned.trim().replace(/\n{3,}/g, '\n\n');
  return cleaned;
}

// Local Notification Center
state.notifications = [];

function addNotification(title, text, type = 'info') {
  const notif = {
    id: Date.now() + Math.random(),
    title,
    text: removeFilePathInfo(text),
    time: new Date(),
    read: false,
    type
  };
  state.notifications.unshift(notif);
  renderNotifications();
}

function renderNotifications() {
  const badge = $('notifBadge');
  const list = $('notifsList');
  if (!badge || !list) return;
  
  const unreadCount = state.notifications.filter(n => !n.read).length;
  badge.textContent = unreadCount;
  if (unreadCount > 0) {
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
  
  if (state.notifications.length === 0) {
    list.innerHTML = `<div style="padding: 20px; text-align: center; color: var(--text-secondary); font-size: 0.8rem;">No new notifications</div>`;
    return;
  }
  
  list.innerHTML = state.notifications.map(n => {
    const d = n.time;
    const timeStr = `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
    return `
      <div class="notif-item ${n.read ? '' : 'unread'}" data-id="${n.id}">
        <div class="notif-item-title">
          <span>${escHtml(n.title)}</span>
          <span class="notif-item-time">${timeStr}</span>
        </div>
        <div class="notif-item-text">${escHtml(n.text)}</div>
      </div>
    `;
  }).join('');
  
  list.querySelectorAll('.notif-item').forEach(item => {
    item.addEventListener('click', () => {
      const id = parseFloat(item.dataset.id);
      const n = state.notifications.find(not => not.id === id);
      if (n) {
        n.read = true;
        renderNotifications();
      }
    });
  });
}

function updateExportChatPdfBtnVisibility() {
  const isExportActive = els.chatMessages.classList.contains('export-mode-active');
  const checked = document.querySelectorAll('.chat-select-check:checked');
  const btn = $('exportChatPdfBtn');
  if (btn) {
    btn.style.display = (isExportActive && checked.length > 0) ? 'inline-flex' : 'none';
  }
}

async function exportChatPdf() {
  const sessionId = state.activeProject?.id || state.uploadedSession;
  if (!sessionId) { toast('No active session. Run an analysis first.', 'warning'); return; }
  
  const checked = document.querySelectorAll('.chat-select-check:checked');
  const selectedMessages = [];
  checked.forEach(chk => {
    const idx = parseInt(chk.dataset.idx, 10);
    const msg = state.chatHistory[idx];
    if (msg) {
      selectedMessages.push(msg);
    }
  });
  
  if (selectedMessages.length === 0) {
    toast('Select at least one message to export.', 'warning');
    return;
  }
  
  try {
    toast('Generating PDF...', 'info');
    const fd = new FormData();
    fd.append('session_id', sessionId);
    fd.append('messages_json', JSON.stringify(selectedMessages));
    
    const res = await fetch('/api/export-chat-pdf', {
      method: 'POST',
      body: fd
    });
    
    if (!res.ok) throw new Error('PDF generation failed');
    
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chat_history_${sessionId}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    toast('PDF exported successfully!', 'success');
  } catch (e) {
    toast('Error exporting PDF: ' + e.message, 'error');
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Utilities
// ────────────────────────────────────────────────────────────────────────────
function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;');
}

// ────────────────────────────────────────────────────────────────────────────
// Initialise
// ────────────────────────────────────────────────────────────────────────────
(async function init() {
  await loadLlmSettings();
  loadProjects();
  syncTaskCards();
  resetWizardState();
  showScreen('landing');
  setStatus('● Idle', 'idle');

  if (window.lucide) {
    lucide.createIcons();
  }

  // Wire Selection Hub Cards
  if (els.btnEnterChat) {
    els.btnEnterChat.addEventListener('click', () => {
      const p = state.activeProject;
      if (!p) return;
      if (els.btnSectionChat && els.btnSectionChat.parentNode) {
        els.btnSectionChat.parentNode.classList.remove('hidden');
      }
      if (els.areaHub) els.areaHub.classList.add('hidden');
      switchSection('chat');
      setBreadcrumb(p.name, 'Crew Chat');
    });
  }

  if (els.btnEnterAgentic) {
    els.btnEnterAgentic.addEventListener('click', () => {
      const p = state.activeProject;
      if (!p) return;
      if (p.status === 'running') {
        showScreen('running');
        return;
      }
      if (els.btnSectionChat && els.btnSectionChat.parentNode) {
        els.btnSectionChat.parentNode.classList.remove('hidden');
      }
      if (els.areaHub) els.areaHub.classList.add('hidden');
      switchSection('agentic');
      setBreadcrumb(p.name, 'Crew Analysis');
    });
  }

  // Wire section switcher
  if (els.btnSectionChat) {
    els.btnSectionChat.addEventListener('click', () => {
      const p = state.activeProject;
      if (els.areaHub) els.areaHub.classList.add('hidden');
      switchSection('chat');
      if (p) setBreadcrumb(p.name, 'Crew Chat');
    });
  }
  if (els.btnSectionAgentic) {
    els.btnSectionAgentic.addEventListener('click', () => {
      const p = state.activeProject;
      if (els.areaHub) els.areaHub.classList.add('hidden');
      switchSection('agentic');
      if (p) setBreadcrumb(p.name, 'Crew Analysis');
    });
  }
  if (els.chatBackBtn) {
    els.chatBackBtn.addEventListener('click', () => {
      goToWorkspaceHub();
    });
  }

  // Wire Column Action Modal & Quick buttons
  function openColumnActionModal(mode = 'rename') {
    const modal = document.getElementById('columnActionModal');
    const select = document.getElementById('colActionSelect');
    const renameGroup = document.getElementById('colRenameGroup');
    const modalTitle = document.getElementById('colModalTitle');
    const submitBtn = document.getElementById('colActionSubmitBtn');
    if (!modal || !select) return;

    // Populate dropdown options
    const cols = state.columns || [];
    if (!cols.length) {
      toast('No columns available in current dataset.', 'error');
      return;
    }
    select.innerHTML = cols.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');

    state.colActionCurrentMode = mode;
    if (mode === 'rename') {
      if (modalTitle) modalTitle.innerHTML = '<i data-lucide="edit" style="width: 18px; height: 18px; color: var(--violet-light);"></i> Rename Column';
      if (renameGroup) renameGroup.classList.remove('hidden');
      if (submitBtn) submitBtn.textContent = 'Apply Rename';
    } else {
      if (modalTitle) modalTitle.innerHTML = '<i data-lucide="trash-2" style="width: 18px; height: 18px; color: var(--rose);"></i> Delete Column';
      if (renameGroup) renameGroup.classList.add('hidden');
      if (submitBtn) submitBtn.textContent = 'Delete Column';
    }
    modal.classList.remove('hidden');
  }
  window.openColumnActionModal = openColumnActionModal;

  // Bind Submit / Cancel for Column Action Modal
  const colSubmit = document.getElementById('colActionSubmitBtn');
  const colCancel = document.getElementById('colActionCancelBtn');
  const colClose = document.getElementById('closeColActionModalBtn');
  const colModal = document.getElementById('columnActionModal');

  if (colCancel) colCancel.addEventListener('click', () => colModal?.classList.add('hidden'));
  if (colClose) colClose.addEventListener('click', () => colModal?.classList.add('hidden'));

  if (colSubmit) {
    colSubmit.addEventListener('click', () => {
      const select = document.getElementById('colActionSelect');
      const newNameInput = document.getElementById('colActionNewName');
      const targetCol = select?.value;
      if (!targetCol) return;

      const mode = state.colActionCurrentMode || 'rename';
      if (mode === 'rename') {
        const newName = newNameInput?.value?.trim();
        if (!newName) {
          toast('Please enter a new name for the column.', 'error');
          return;
        }
        els.chatInput.value = `Rename column \`${targetCol}\` to \`${newName}\` in the dataset`;
      } else {
        els.chatInput.value = `Delete column \`${targetCol}\` from the dataset`;
      }
      colModal?.classList.add('hidden');
      if (newNameInput) newNameInput.value = '';
      sendChat();
    });
  }

  // Bind Chart Zoom Modal Close Button
  const closeZoomBtn = document.getElementById('closeChartZoomBtn');
  if (closeZoomBtn) {
    closeZoomBtn.addEventListener('click', () => {
      document.getElementById('chartZoomModal')?.classList.add('hidden');
    });
  }

  // Wire quick action buttons
  if (els.btnRenameColQuick) {
    els.btnRenameColQuick.addEventListener('click', () => openColumnActionModal('rename'));
  }

  if (els.btnDeleteColQuick) {
    els.btnDeleteColQuick.addEventListener('click', () => openColumnActionModal('delete'));
  }

  // Wire agentic pipeline launch button
  if (els.btnRunAgenticPipeline) {
    els.btnRunAgenticPipeline.addEventListener('click', () => {
      state.uploadedSession = state.activeProject?.id;
      state.uploadedFile = { name: state.activeProject?.filename || 'dataset.csv' };
      if (!checkApiKeySet()) return;
      openConfigModal();
    });
  }

  // Wire run in background and dismiss notification buttons
  const btnBg = $('btnRunInBackground');
  if (btnBg) {
    btnBg.addEventListener('click', () => {
      const p = state.activeProject;
      if (p) {
        goToWorkspaceHub();
        showScreen('results');
        toast('Running in background. Check notifications for progress.', 'info');
      }
    });
  }

  const btnDismiss = $('dismissNotif');
  if (btnDismiss) {
    btnDismiss.addEventListener('click', (e) => {
      e.stopPropagation();
      const notif = $('analysisNotification');
      if (notif) notif.classList.add('hidden');
    });
  }

  // Performance Metrics logic
  async function loadMetrics() {
    try {
      const res = await fetch('/api/metrics');
      if (!res.ok) throw new Error('Failed to fetch metrics');
      const data = await res.json();
      
      const totalRuns = data.length;
      let totalTime = 0;
      let totalTokens = 0;
      let totalCost = 0;
      
      data.forEach(run => {
        totalTime += run.total_time || 0;
        totalTokens += run.token_usage || 0;
        totalCost += run.estimated_cost || 0;
      });
      
      const avgTime = totalRuns > 0 ? (totalTime / totalRuns).toFixed(1) : 0;
      
      const runsEl = $('metricsTotalRuns');
      const timeEl = $('metricsAvgTime');
      const tokensEl = $('metricsTotalTokens');
      const costEl = $('metricsTotalCost');
      
      if (runsEl) runsEl.textContent = totalRuns;
      if (timeEl) timeEl.textContent = `${avgTime}s`;
      if (tokensEl) tokensEl.textContent = totalTokens.toLocaleString();
      if (costEl) costEl.textContent = `$${totalCost.toFixed(3)}`;
      
      const tbody = $('metricsTableBody');
      if (tbody) {
        tbody.innerHTML = '';
        
        if (data.length === 0) {
          tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 20px; color: var(--text-secondary);">No run history recorded yet.</td></tr>`;
          return;
        }
        
        const sorted = [...data].reverse();
        sorted.forEach(run => {
          const tr = document.createElement('tr');
          tr.style.borderBottom = '1px solid var(--border)';
          
          const ts = new Date(run.timestamp).toLocaleString();
          const statusText = run.success ? '✓ Success' : '✗ Failed';
          const statusStyle = run.success ? 'color: var(--emerald); font-weight: 600;' : 'color: var(--rose); font-weight: 600;';
          
          tr.innerHTML = `
            <td style="padding: 12px 20px; font-weight: 500;">${escHtml(run.dataset_name || 'dataset.csv')}</td>
            <td style="padding: 12px 20px; color: var(--text-secondary);">${run.rows || 0} x ${run.columns || 0}</td>
            <td style="padding: 12px 20px;">${(run.total_time || 0).toFixed(1)}s</td>
            <td style="padding: 12px 20px;">${(run.token_usage || 0).toLocaleString()}</td>
            <td style="padding: 12px 20px; color: var(--amber); font-weight: 500;">$${(run.estimated_cost || 0).toFixed(3)}</td>
            <td style="padding: 12px 20px; color: var(--text-secondary);">${ts}</td>
            <td style="padding: 12px 20px; ${statusStyle}">${statusText}</td>
          `;
          tbody.appendChild(tr);
        });
      }
    } catch (err) {
      console.error(err);
      toast('Failed to load performance metrics', 'error');
    }
  }

  if (els.sidebarMetricsBtn) {
    els.sidebarMetricsBtn.addEventListener('click', () => {
      showScreen('metrics');
      loadMetrics();
    });
  }
  
  if (els.backToDashboardBtn) {
    els.backToDashboardBtn.addEventListener('click', () => {
      if (state.activeProject) {
        showScreen('results');
      } else {
        showScreen('landing');
      }
    });
  }

  // Wire Notification Bell & Dropdown
  const bellBtn = $('notifBellBtn');
  const dropdown = $('notifDropdown');
  if (bellBtn && dropdown) {
    bellBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dropdown.classList.toggle('hidden');
      if (!dropdown.classList.contains('hidden')) {
        state.notifications.forEach(n => n.read = true);
        renderNotifications();
      }
    });
    
    document.addEventListener('click', (e) => {
      if (!dropdown.contains(e.target) && e.target !== bellBtn) {
        dropdown.classList.add('hidden');
      }
    });
  }
  
  const clearNotifsBtn = $('clearNotifsBtn');
  if (clearNotifsBtn) {
    clearNotifsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.notifications = [];
      renderNotifications();
    });
  }

  // Wire Terms of Service modal
  const tosModal = $('tosModal');
  const tosBtn = $('sidebarTosBtn');
  const closeTos = $('closeTosModal');
  const acceptTos = $('acceptTosBtn');
  
  if (tosBtn && tosModal) {
    tosBtn.addEventListener('click', () => {
      tosModal.classList.remove('hidden');
    });
  }
  if (closeTos && tosModal) {
    closeTos.addEventListener('click', () => {
      tosModal.classList.add('hidden');
    });
  }
  if (acceptTos && tosModal) {
    acceptTos.addEventListener('click', () => {
      tosModal.classList.add('hidden');
      toast('Thank you for accepting the Terms of Service.', 'success');
    });
  }
  if (tosModal) {
    tosModal.addEventListener('click', (e) => {
      if (e.target === tosModal) {
        tosModal.classList.add('hidden');
      }
    });
  }

  // Wire Export Chat PDF button & Toggle Export Mode
  const btnExportChat = $('exportChatPdfBtn');
  if (btnExportChat) {
    btnExportChat.addEventListener('click', () => {
      exportChatPdf();
      // Auto-exit export mode after successful download trigger
      if (els.toggleExportModeBtn) els.toggleExportModeBtn.click();
    });
  }

  if (els.toggleExportModeBtn) {
    els.toggleExportModeBtn.addEventListener('click', () => {
      const isActive = els.chatMessages.classList.toggle('export-mode-active');
      if (isActive) {
        els.toggleExportModeBtn.innerHTML = '<i data-lucide="x" style="width:12px; height:12px;"></i> Cancel';
        els.toggleExportModeBtn.style.background = 'rgba(255, 37, 42, 0.15)';
        els.toggleExportModeBtn.style.borderColor = 'rgba(255, 37, 42, 0.4)';
        els.toggleExportModeBtn.style.color = 'var(--rose)';
      } else {
        els.toggleExportModeBtn.innerHTML = '<i data-lucide="share-2" style="width:12px; height:12px;"></i> Export Chat';
        els.toggleExportModeBtn.style.background = '';
        els.toggleExportModeBtn.style.borderColor = '';
        els.toggleExportModeBtn.style.color = '';
        // Uncheck all
        document.querySelectorAll('.chat-select-check').forEach(chk => chk.checked = false);
      }
      updateExportChatPdfBtnVisibility();
      if (window.lucide) lucide.createIcons();
    });
  }

  // ── Auto-Update & Version Checking System ──────────────────────────────────
  async function initUpdateSystem() {
    const btnCheckUpdate = document.getElementById('sidebarCheckUpdateBtn');
    const updateBtnText = document.getElementById('sidebarUpdateBtnText');
    const updateIcon = document.getElementById('sidebarUpdateIcon');
    const versionLabel = document.getElementById('crewlyzeVersionLabel');

    // Pop-up elements
    const popup = document.getElementById('crewlyzeUpdatePopup');
    const popupCloseBtn = document.getElementById('updatePopupCloseBtn');
    const popupRemindBtn = document.getElementById('updatePopupRemindBtn');
    const popupInstallBtn = document.getElementById('updatePopupInstallBtn');
    const popupNotesLink = document.getElementById('updatePopupNotesLink');
    const popupTitle = document.getElementById('updatePopupTitle');
    const currentVerText = document.getElementById('updateCurrentVerText');
    const latestVerText = document.getElementById('updateLatestVerText');
    const popupDesc = document.getElementById('updatePopupDescription');
    const popupStatus = document.getElementById('updatePopupStatus');
    const statusText = document.getElementById('updateStatusText');

    let currentUpdateData = null;

    function showUpdatePopup(data) {
      if (!popup) return;
      currentUpdateData = data;

      if (currentVerText) currentVerText.textContent = `v${data.current_version}`;
      if (latestVerText) latestVerText.textContent = `v${data.latest_version}`;
      if (popupTitle) {
        popupTitle.textContent = data.release_name || `Crewlyze v${data.latest_version} Available`;
      }
      if (popupNotesLink) {
        popupNotesLink.href = data.release_url || 'https://github.com/sowmiyan-s/crewlyze/releases';
      }
      if (popupStatus) {
        popupStatus.classList.add('hidden');
      }
      if (popupInstallBtn) {
        popupInstallBtn.disabled = false;
        popupInstallBtn.innerHTML = `
          <i data-lucide="download-cloud"></i>
          <span>Update Now</span>
        `;
      }

      // Populate description snippet if available
      if (popupDesc) {
        if (data.release_notes && data.release_notes.trim().length > 0) {
          const firstLines = data.release_notes
            .split('\n')
            .map(l => l.trim().replace(/^[#*-\s]+/, ''))
            .filter(l => l.length > 5)
            .slice(0, 2)
            .join(' • ');
          popupDesc.textContent = firstLines.length > 130 ? firstLines.slice(0, 127) + '...' : firstLines;
        } else {
          popupDesc.textContent = `Crewlyze v${data.latest_version} is available with new capabilities, enhancements, and speed optimizations.`;
        }
      }

      popup.classList.remove('hidden');
      if (window.lucide) {
        try { window.lucide.createIcons({ root: popup }); } catch (e) {}
      }
    }

    function hideUpdatePopup(snooze = false) {
      if (!popup) return;
      popup.classList.add('hidden');
      if (snooze && currentUpdateData && currentUpdateData.latest_version) {
        try {
          sessionStorage.setItem('crewlyze_dismissed_update', currentUpdateData.latest_version);
        } catch (e) {}
      }
    }

    if (popupCloseBtn) {
      popupCloseBtn.addEventListener('click', () => hideUpdatePopup(true));
    }
    if (popupRemindBtn) {
      popupRemindBtn.addEventListener('click', () => hideUpdatePopup(true));
    }

    if (popupInstallBtn) {
      popupInstallBtn.addEventListener('click', async () => {
        if (!currentUpdateData) return;
        
        popupInstallBtn.disabled = true;
        if (popupStatus) {
          popupStatus.classList.remove('hidden');
          if (statusText) statusText.textContent = '🚀 Launching updater assistant...';
        }

        try {
          const res = await fetch('/api/system/update', { method: 'POST' });
          const resData = await res.json();
          if (resData.status === 'redirect') {
            window.open(resData.url, '_blank');
            if (statusText) statusText.textContent = 'Opening GitHub release page...';
          } else {
            if (statusText) {
              statusText.textContent = '✅ Updater active! Complete setup in the launched window.';
            }
            toast('🚀 Update installer launched in background', 'info', 4000);
            setTimeout(() => {
              hideUpdatePopup(false);
            }, 6000);
          }
        } catch (e) {
          if (statusText) statusText.textContent = 'Redirecting to GitHub release download...';
          window.open('https://github.com/sowmiyan-s/crewlyze/releases/latest', '_blank');
        }
      });
    }

    async function checkVersion(userInitiated = false) {
      if (updateIcon) updateIcon.style.animation = 'spin 1s linear infinite';
      if (updateBtnText && userInitiated) updateBtnText.textContent = 'Checking...';

      try {
        const res = await fetch('/api/system/version');
        if (!res.ok) throw new Error('API error');
        const data = await res.json();

        if (versionLabel && data.current_version) {
          versionLabel.textContent = `Crewlyze v${data.current_version}`;
        }

        if (data.update_available) {
          if (updateBtnText) {
            updateBtnText.textContent = `v${data.latest_version} Available!`;
          }
          if (btnCheckUpdate) {
            btnCheckUpdate.style.background = 'rgba(16, 185, 129, 0.15)';
            btnCheckUpdate.style.borderColor = 'rgba(16, 185, 129, 0.4)';
            btnCheckUpdate.style.color = '#10b981';
            btnCheckUpdate.style.fontWeight = '700';
            btnCheckUpdate.title = `Update to v${data.latest_version} now!`;
          }

          const dismissedVer = sessionStorage.getItem('crewlyze_dismissed_update');
          if (userInitiated || dismissedVer !== data.latest_version) {
            showUpdatePopup(data);
          }
        } else {
          if (userInitiated) {
            if (updateBtnText) updateBtnText.textContent = 'Up to date';
            toast(`✨ Crewlyze is up to date (v${data.current_version})!`, 'success', 3000);
          }
        }
      } catch (err) {
        if (userInitiated) {
          if (updateBtnText) updateBtnText.textContent = 'Offline';
          toast('Unable to check for updates at this moment.', 'warning', 3000);
        }
      } finally {
        if (updateIcon) updateIcon.style.animation = '';
        setTimeout(() => {
          if (updateBtnText && !btnCheckUpdate?.title.includes('Update to')) {
            updateBtnText.textContent = 'Update';
          }
        }, 3000);
      }
    }

    if (btnCheckUpdate) {
      btnCheckUpdate.addEventListener('click', (e) => {
        e.stopPropagation();
        checkVersion(true);
      });
    }

    // Passive check on boot disabled (no auto-bumper)
  }

  initUpdateSystem();

  // Always land cleanly on the Landing Home Page on page refresh (F5) instead of auto-opening past projects
  setTimeout(async () => {
    localStorage.removeItem('crewlyze_active_project_id');
    localStorage.removeItem('crewlyze_active_section');
    if (typeof showScreen === 'function') {
      showScreen('landing');
    }
  }, 200);
})();

// preload.cjs
// The only doorway between the interface and the machine. Context isolation
// stays on and the renderer receives exactly these named calls, nothing more.

const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('docuherence', {
  state: call('state'),
  listEditors: call('editors:list'),
  setSettings: call('settings:set'),

  addDocumentDialog: call('doc:addDialog'),
  createDocument: call('doc:create'),
  createDemo: call('doc:createDemo'),
  openDocument: call('doc:open'),
  documentModel: call('doc:model'),
  applyEdits: call('doc:applyEdits'),
  structureEdit: call('doc:structure'),
  versions: call('doc:versions'),
  importVersion: call('doc:importVersion'),
  compare: call('doc:compare'),
  branch: call('doc:branch'),
  checkout: call('doc:checkout'),
  merge: call('doc:merge'),
  revert: call('doc:revert'),
  publish: call('doc:publish'),
  nameVersion: call('doc:nameVersion'),
  describeVersion: call('doc:describeVersion'),
  importReturned: call('doc:importReturned'),
  renameDocument: call('doc:rename'),
  archiveDocument: call('doc:archive'),
  setCollection: call('doc:collection'),
  deleteDocument: call('doc:delete'),
  exportVersion: call('doc:exportVersion'),

  addTask: call('task:add'),
  setTaskDone: call('task:done'),
  addComment: call('comment:add'),

  exportBundle: call('share:exportBundle'),
  importBundle: call('share:importBundle'),
  setSyncFolder: call('sync:setFolder'),
  clearSyncFolder: call('sync:clearFolder'),
  syncNow: call('sync:now'),
  reveal: call('reveal'),
  readLicense: call('license:text'),

  // Push events from the main process, so the interface reflects reality
  // the moment a save lands or a collaborator's bundle arrives.
  onChange: (fn) => ipcRenderer.on('state-changed', () => fn()),
  onVersionRecorded: (fn) => ipcRenderer.on('version-recorded', (_e, p) => fn(p)),
  onBundlesArrived: (fn) => ipcRenderer.on('bundles-arrived', (_e, p) => fn(p)),
  // A menu item was chosen. Carries only the item's name; the page does what
  // the matching button does.
  onMenu: (fn) => ipcRenderer.on('menu', (_e, action) => fn(action)),
});

import { NativeModules, Platform } from "react-native";
import type { Exit } from "./exits";
import type { RootAnswer, ShizukuState } from "./rootCard";
import type { ShizukuApps, ShizukuEdition } from "./shizukuChoice";

// Starts and stops the engine process through the native module; api.ts talks
// to the running engine over HTTP.

interface EngineNativeModule {
  /** Starts the foreground service, which starts the engine. Idempotent. */
  start(): Promise<void>;
  stop(): Promise<void>;
  /** The engine's log for this run, newest last. */
  log(): Promise<string>;
  /** The ends of the engine's log and of the one from its start before. */
  logs(): Promise<EngineLogs>;
  /** Why Android ended the app the last few times, newest first, and none before Android 11. */
  exits(): Promise<Exit[]>;
  /** Whether the started process is alive, which an empty log cannot tell. */
  alive(): Promise<boolean>;
  storageGranted(): Promise<boolean>;
  /** False on an Android 10 that keeps the app in scoped storage. */
  storagePossible(): Promise<boolean>;
  /** Opens the settings page that grants all-files access, which Android 11 and later have. */
  openStorageSettings(): Promise<void>;
  /** Opens the app's settings, where a refused permission can be changed. */
  openAppSettings(): Promise<void>;
  openNotificationSettings(): Promise<void>;
  /** Opens the battery optimisation list, where OEMs decide whether background jobs run. */
  openBatterySettings(): Promise<void>;
  /** The wifi the phone is on and how far Android lets ArrowLoop see it; tells the engine too. */
  wifi(): Promise<WifiReading>;
  openLocationSettings(): Promise<void>;
  /** Writes a settings backup and returns its path; an empty path means Downloads. */
  exportSettings(json: string, path: string): Promise<string>;
  /** Reads a backup; an empty path means the default place. */
  importSettings(path: string): Promise<string>;
  backupPath(): Promise<string>;
  /** Opens Android's file picker; resolves with the file chosen, or null on Back. */
  pickBackup(): Promise<PickedFile | null>;
  /** Asks where a text file goes, offering the name, and writes it; resolves false on Back. */
  saveText(name: string, text: string): Promise<boolean>;
  /** Asks where the bug report goes, offering the name, and writes the engine's zip; resolves false on Back. */
  saveDiagnostics(name: string): Promise<boolean>;
  /** Whether the phone has a real screen lock rather than a swipe. */
  hasDeviceLock(): Promise<boolean>;
  /** Asks for the phone's lock and resolves true when it was given. */
  confirmDeviceLock(title: string, detail: string): Promise<boolean>;

  devicePolicy(): Promise<DevicePolicy>;
  /** Stores the given conditions and tells the engine; omitted ones keep their value. */
  setDevicePolicy(policy: Partial<DeviceConditions>): Promise<void>;
  /** Whether the engine answers over HTTP, not merely whether its process lives. */
  answering(): Promise<boolean>;
  /** Where the engine listens and the token every request carries, or null while it does not listen. */
  door(): Promise<Door | null>;
  /** "day" or "days" for that many, which Hermes cannot say. */
  dayWord(count: number, lang: string): string;
  batteryExempt(): Promise<boolean>;
  /** Whether the maker of this phone has background rules beside Android's battery optimisation. */
  hasMakerRules(): Promise<boolean>;
  /** Opens the maker's page for them, or the app's own settings where it is missing. */
  openMakerRules(): Promise<void>;
  /** The package of the store that installed the app, "" for an APK installed by hand. */
  installer(): Promise<string>;
  /** Copies to the clipboard; React Native's own Clipboard is deprecated. Android shows no secret it copied. */
  copy(value: string, secret: boolean): Promise<void>;
  /** Whether the Android Keystore lost the engine's key and nobody has read so yet. */
  lostKey(): Promise<boolean>;
  readLostKey(): Promise<void>;
  /** Material You's primary for each look, or null below Android 12. */
  systemAccent(): Promise<AccentTones | null>;
  /** Hands the look to the automation picker, which draws it without React Native; see pluginLook.ts. */
  setLook(json: string): Promise<void>;
  /** Opens the window on another instance at the path its engine handed out. */
  openRemote(path: string, title: string, close: string): Promise<void>;
  lightNavigationBar(light: boolean): void;

  /** How Android/data stands, after starting its server if it is switched on. */
  appData(): Promise<AppData>;
  /** Switches Android/data on or off and starts the engine over. */
  setAppData(on: boolean): Promise<AppData>;
  /** Switches the Root target on or off and starts the engine over. */
  setRootTarget(on: boolean): Promise<AppData>;
  /** Keeps to the given way and starts the server and the engine over. */
  setAppDataWay(way: AppDataWay): Promise<AppData>;
  /** Stores what runs as su, asks it for root again and starts over. */
  setAppDataSu(su: string): Promise<AppData>;
  /** Runs su again, so the root manager shows its prompt. */
  requestRoot(): Promise<AppData>;
  /** Shows Shizuku's permission dialog and resolves once it is answered. While Shizuku is stopped its app opens instead. */
  askShizuku(): Promise<AppData>;
  /** Opens the app of one edition, where the person starts it. */
  openShizuku(edition: ShizukuEdition): void;

  /** The folders other apps share with ArrowLoop through Android's file picker. */
  sharedFolders(): Promise<SharedFolder[]>;
  /** Opens the file picker; resolves once a folder is kept and the engine started over. */
  addSharedFolder(): Promise<SharedFolder[]>;
  /** Gives a folder back and starts the engine over. */
  removeSharedFolder(uri: string): Promise<SharedFolder[]>;
  /**
   * Shows the window of the app that keeps a shared folder locked, by its name
   * in the Apps target, and starts the jobs its lock failed once it is open.
   */
  unlock(folder: string): Promise<void>;
}

/** The way to the engine, with an origin like "http://127.0.0.1:41233". */
export interface Door {
  origin: string;
  token: string;
}

export interface EngineLogs {
  current: string;
  /** The log the engine wrote before its last start, which is the one a killed run left. */
  previous: string;
}

/** A file chosen in Android's picker, which has a name to show but no path. */
export interface PickedFile {
  name: string;
  text: string;
  /** The file in base64 when it is no text, as a zip or a database is not. */
  data?: string;
}

/** Material 3's primary for the light and the dark look, as ARGB ints. */
export interface AccentTones {
  light: number;
  dark: number;
}

/** A folder another app shares, as it shows up in the Apps target. */
export interface SharedFolder {
  name: string;
  /** The grant, which removeSharedFolder takes back. */
  uri: string;
  /** The app the folder comes from. */
  app: string;
}

/**
 * Whether the engine can reach Android/data, and if not, why. Anything but
 * `off` means the switch is on.
 */
export type AppDataState =
  | "off"
  /** Through su: read and write. */
  | "root"
  /** Through Shizuku as the adb shell user: read only. */
  | "shizuku"
  /** Neither root nor Shizuku on this phone. */
  | "noWay"
  /** Nothing runs under the name set for su. */
  | "noSu"
  /** su runs but has not given root. */
  | "rootDenied"
  | "noShizuku"
  | "shizukuStopped"
  | "shizukuDenied"
  /** The server stopped twice. */
  | "failed";

export type AppDataWay = "root" | "shizuku";

/**
 * Whether the engine can read the whole file system as the Root target, and
 * if not, why. Only su can give it, so only su's answers occur.
 */
export type RootTargetState = Extract<AppDataState, "off" | "root" | "noSu" | "rootDenied" | "failed">;

export interface AppData {
  state: AppDataState;
  /** The way picked, or while none is, the way last tried. */
  way: AppDataWay;
  /** False once su was found missing, which leaves root out. */
  root: boolean;
  /** Whether Shizuku is installed or running. */
  shizuku: boolean;
  /** What runs as su: a command name or a path. */
  su: string;
  rootTarget: RootTargetState;
  rootAnswer: RootAnswer;
  shizukuState: ShizukuState;
  shizukuApps: ShizukuApps;
}

/**
 * The run conditions somebody chose. Kept apart from the live readings in
 * DevicePolicy, since only these may be written.
 */
export interface DeviceConditions {
  onlyCharging: boolean;
  onlyWifi: boolean;
  /** Percent, 0 to 95. Zero is off. */
  minBattery: number;
  notRoaming: boolean;
  /** About cost rather than transport: a wifi network can be metered. */
  notMetered: boolean;
}

export interface DevicePolicy extends DeviceConditions {
  charging: boolean;
  /** On wifi or a cable, as opposed to mobile data. */
  onWifi: boolean;
  /** 0 to 100, or -1 before the first reading. */
  battery: number;
  roaming: boolean;
  metered: boolean;
  /** Empty unless something is holding automatic runs back. */
  holding: string;
}

/**
 * The wifi the phone is on, as far as Android lets ArrowLoop see it. Android
 * names it only to an app with location access while the location is on, and
 * to one in the background only with access all the time.
 */
export interface WifiReading {
  /** Empty off wifi, and whenever Android keeps the name back. */
  name: string;
  access: "none" | "foreground" | "always";
  locationOn: boolean;
}

/** What a build without the native module reports: nothing held. */
const NOTHING_HELD: DevicePolicy = {
  onlyCharging: false,
  onlyWifi: false,
  minBattery: 0,
  notRoaming: false,
  notMetered: false,
  charging: true,
  onWifi: true,
  battery: 100,
  roaming: false,
  metered: false,
  holding: "",
};

/** What a build without the native module reports: no wifi it could name. */
const NO_WIFI: WifiReading = { name: "", access: "none", locationOn: false };

/** What a build without the native module reports: switched off. */
const NO_APP_DATA: AppData = {
  state: "off",
  way: "root",
  root: true,
  shizuku: false,
  su: "su",
  rootTarget: "off",
  rootAnswer: "unknown",
  shizukuState: "missing",
  shizukuApps: { editions: [], current: null, unknown: false, shared: null },
};

const native = NativeModules.ArrowLoopEngine as EngineNativeModule | undefined;

/**
 * Throws where the native module is absent (`expo start`, the web target), so
 * a development build never looks as if it started an engine.
 */
function missing(): never {
  throw new Error(
    Platform.OS === "android"
      ? "the engine module is missing from this build"
      : `there is no engine on ${Platform.OS}; ArrowLoop's engine is Android-only`,
  );
}

export const engine = {
  start: () => (native ? native.start() : missing()),
  stop: () => (native ? native.stop() : missing()),
  log: () => (native ? native.log() : Promise.resolve("")),
  logs: (): Promise<EngineLogs> => (native ? native.logs() : Promise.resolve({ current: "", previous: "" })),
  exits: (): Promise<Exit[]> => (native ? native.exits() : Promise.resolve([])),
  alive: () => (native ? native.alive() : Promise.resolve(false)),
  storageGranted: () => (native ? native.storageGranted() : Promise.resolve(false)),
  storagePossible: () => (native ? native.storagePossible() : Promise.resolve(false)),
  openStorageSettings: () => (native ? native.openStorageSettings() : missing()),
  openAppSettings: () => (native ? native.openAppSettings() : missing()),
  answering: () => (native ? native.answering() : Promise.resolve(false)),
  door: (): Promise<Door | null> => (native ? native.door() : Promise.resolve(null)),
  openNotificationSettings: () => (native ? native.openNotificationSettings() : missing()),
  openBatterySettings: () => (native ? native.openBatterySettings() : missing()),
  wifi: (): Promise<WifiReading> => (native ? native.wifi() : Promise.resolve(NO_WIFI)),
  openLocationSettings: () => (native ? native.openLocationSettings() : missing()),
  exportSettings: (json: string, path: string) => (native ? native.exportSettings(json, path) : missing()),
  importSettings: (path: string) => (native ? native.importSettings(path) : missing()),
  backupPath: () => (native ? native.backupPath() : missing()),
  pickBackup: () => (native ? native.pickBackup() : missing()),
  saveText: (name: string, text: string) => (native ? native.saveText(name, text) : missing()),
  saveDiagnostics: (name: string) => (native ? native.saveDiagnostics(name) : missing()),
  hasDeviceLock: () => (native ? native.hasDeviceLock() : Promise.resolve(false)),
  confirmDeviceLock: (title: string, detail: string) =>
    native ? native.confirmDeviceLock(title, detail) : missing(),
  devicePolicy: () => (native ? native.devicePolicy() : Promise.resolve(NOTHING_HELD)),
  setDevicePolicy: (policy: Partial<DeviceConditions>) =>
    native ? native.setDevicePolicy(policy) : missing(),
  dayWord: (count: number, lang: string) => (native ? native.dayWord(count, lang) : ""),
  batteryExempt: () => (native ? native.batteryExempt() : Promise.resolve(true)),
  hasMakerRules: () => (native ? native.hasMakerRules() : Promise.resolve(false)),
  openMakerRules: () => (native ? native.openMakerRules() : missing()),
  installer: () => (native ? native.installer() : Promise.resolve("")),
  copy: (value: string, secret = false) => (native ? native.copy(value, secret) : missing()),
  lostKey: () => (native ? native.lostKey() : Promise.resolve(false)),
  readLostKey: () => (native ? native.readLostKey() : Promise.resolve()),
  systemAccent: (): Promise<AccentTones | null> => (native ? native.systemAccent() : Promise.resolve(null)),
  setLook: (json: string) => (native ? native.setLook(json) : Promise.resolve()),
  openRemote: (path: string, title: string, close: string) =>
    native ? native.openRemote(path, title, close) : missing(),
  lightNavigationBar: (light: boolean) => native?.lightNavigationBar(light),
  appData: (): Promise<AppData> => (native ? native.appData() : Promise.resolve(NO_APP_DATA)),
  setAppData: (on: boolean) => (native ? native.setAppData(on) : missing()),
  setRootTarget: (on: boolean) => (native ? native.setRootTarget(on) : missing()),
  setAppDataWay: (way: AppDataWay) => (native ? native.setAppDataWay(way) : missing()),
  setAppDataSu: (su: string) => (native ? native.setAppDataSu(su) : missing()),
  requestRoot: () => (native ? native.requestRoot() : missing()),
  askShizuku: () => (native ? native.askShizuku() : missing()),
  openShizuku: (edition: ShizukuEdition) => (native ? native.openShizuku(edition) : missing()),
  sharedFolders: (): Promise<SharedFolder[]> => (native ? native.sharedFolders() : Promise.resolve([])),
  addSharedFolder: () => (native ? native.addSharedFolder() : missing()),
  removeSharedFolder: (uri: string) => (native ? native.removeSharedFolder(uri) : missing()),
  unlock: (folder: string) => (native ? native.unlock(folder) : missing()),
  /** Whether this build has an engine at all. */
  available: Boolean(native),
};

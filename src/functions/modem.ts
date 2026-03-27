import { EventEmitter } from "events";
import pdu from "node-pdu";
import Helper from "node-pdu/PDU/Helper.js";
import { AutoDetectTypes } from "@serialport/bindings-cpp";
import { SerialPort, SerialPortOpenOptions } from "serialport";
import { installUssdSupport } from "./ussd";

type ResultStatus = "success" | "ERROR" | "fail" | "Error";
type Encoding = "7bit" | "8bit" | "16bit";
type SmsMode = "PDU" | "SMS";
type ModemTypeName =
  | "UNKNOWN"
  | "INTERNATIONAL"
  | "NATIONAL"
  | "ACCEPTER_INTO_NET"
  | "SUBSCRIBER_NET"
  | "ALPHANUMERICAL"
  | "TRIMMED"
  | "RESERVED";
type ModemPlanName = "UNKNOWN" | "ISDN" | "X_121" | "TELEX" | "NATIONAL" | "INDIVIDUAL" | "ERMES" | "RESERVED";

type LegacyCallback<T> = (result?: T, error?: Error) => void;
type NodeCallback<T> = (error: Error | null, result?: T) => void;
type CommandLogicResult<T> = { resultData: T; returnResult: boolean };
type SerialPortCtor = typeof SerialPort;
type SerialPortInstance = SerialPort<AutoDetectTypes>;
type TimeoutHandle = ReturnType<typeof setTimeout>;

interface LoggerLike {
  debug(message: string): void;
}

type ModemOpenOptions = SerialPortOpenOptions<AutoDetectTypes> & {
  autoDeleteOnReceive?: boolean;
  enableConcatenation?: boolean;
  incomingCallIndication?: boolean;
  incomingSMSIndication?: boolean;
  incomingSMSIndicationDelay?: number;
  pin?: string;
  customInitCommand?: string;
  cnmiCommand?: string;
  logger?: LoggerLike;
  parser?: unknown;
  path?: string;
};

interface SmsHeader {
  encoding: Encoding | null;
  smsc: string | null;
  smscType: ModemTypeName | null;
  smscPlan: ModemPlanName | null;
}

interface UdhInfo {
  referenceNumber: number;
  parts: number;
  part: number;
}

interface UdhSegment {
  index: number;
  message: string | null;
  part: number;
}

interface SmsMessage {
  sender: string | null;
  message: string | null;
  index: number;
  msgStatus: number | string | null;
  dateTimeSent: Date | string | null;
  header: SmsHeader;
  udh?: UdhInfo;
  udhs?: UdhSegment[];
}

interface SimMemoryStatus {
  used: number;
  total: number;
}

interface ModemIdentity {
  modem: string;
  status: string;
}

interface CloseResultData {
  comName: string;
  status: "Closed";
}

interface SmsSendQueuedData {
  messageId: string;
  response: string;
}

interface SmsSendData {
  messageId: string;
  message?: string;
  recipient?: string;
  response: string;
}

interface NetworkSignalData {
  signalQuality: string;
  signalStrength?: number;
}

interface OwnNumberData {
  name: string;
  number: string;
}

interface IncomingCallEvent {
  status: "Incoming Call";
  data: {
    number: string;
    numberingScheme: string;
  };
}

interface MemoryFullEvent {
  status: "Memory Full";
  data: SimMemoryStatus;
}

interface IncomingUssdEvent {
  status: "Incoming USSD";
  data: {
    text?: string;
    follow?: string;
    followCode: string;
  };
}

type CommandSuccess<TRequest extends string, TData> = {
  status: "success";
  request: TRequest;
  data: TData;
};

type CommandFailure<TRequest extends string, TData = string> = {
  status: Exclude<ResultStatus, "success">;
  request: TRequest;
  data?: TData;
  error?: unknown;
};

type CommandResult<TRequest extends string, TData> = CommandSuccess<TRequest, TData> | CommandFailure<TRequest, TData>;

type OpenResult = CommandSuccess<"connectModem", ModemIdentity>;
type CloseResult = CommandSuccess<"disconnectModem", CloseResultData>;
type ReadSmsResult = CommandResult<"readSMSById", SmsMessage[] | string>;
type SimMemoryResult = CommandResult<"checkSimMemory", SimMemoryStatus>;
type GenericStatusResult = CommandResult<string, string>;
type PinCheckResult = CommandResult<"checkPINRequired", { pinNeeded: boolean }>;
type DeleteMessageResult = CommandResult<"deleteMessage", { deleted: GenericStatusResult[]; errors: Array<Error | CommandFailure<string>> }>;
type DeleteManyResult = CommandResult<"deleteAllSimMessages" | "deleteSimMessages", string>;
type ModemSerialResult = CommandResult<"getModemSerial", { modemSerial: string } | string>;
type NetworkSignalResult = CommandResult<"getNetworkSignal", NetworkSignalData | string>;
type ExecuteCommandResult = CommandResult<"executeCommand", { result: unknown } | string>;
type OwnNumberResult = CommandResult<"getOwnNumber", OwnNumberData | string>;
type SelectPhonebookResult = CommandResult<"selectPhonebookStorage", string>;
type WritePhonebookResult = CommandResult<"writeToPhonebook", string>;
type SetOwnNumberResult = SelectPhonebookResult | WritePhonebookResult | CommandFailure<"setOwnNumber", string>;
type GetSimInboxResult = CommandResult<"getSimInbox", SmsMessage[] | string>;
type EnableClipResult = CommandResult<"enableCLIP", string>;
type EnableCnmiResult = CommandResult<"enableCNMI", string>;
type HangupCallResult = CommandResult<"hangupCall", string>;
type SendSmsResult =
  | CommandSuccess<"sendSMS" | "SendSMS", SmsSendQueuedData | SmsSendData>
  | CommandFailure<"sendSMS" | "SendSMS", SmsSendData>;

type QueueResult =
  | ReadSmsResult
  | SimMemoryResult
  | GenericStatusResult
  | PinCheckResult
  | DeleteManyResult
  | ModemSerialResult
  | NetworkSignalResult
  | ExecuteCommandResult
  | OwnNumberResult
  | SelectPhonebookResult
  | WritePhonebookResult
  | GetSimInboxResult
  | EnableClipResult
  | EnableCnmiResult
  | HangupCallResult
  | SendSmsResult;

interface CustomModemListener {
  match(newpart: string): boolean;
  process(newpart: string): void;
}

interface PendingIncomingSmsResult extends CommandSuccess<"readSMSById", SmsMessage[]> {
  emitDelay?: TimeoutHandle;
}

interface CommandQueueEvents {
  start: [];
  timeout: [];
}

interface ModemEvents {
  open: [OpenResult];
  close: [ModemIdentity | { modem: string; status: string }];
  error: [{ modem: string }];
  onNewMessageIndicator: [CommandSuccess<"readSMSById", SmsMessage[]>];
  onNewMessage: [SmsMessage[]];
  onSendingMessage: [
    {
      status: "Sending SMS";
      request: "sendingSMS";
      data: SmsSendData;
    }
  ];
  onMessageSent: [SendSmsResult];
  onMessageSendingFailed: [SendSmsResult];
  onNewIncomingCall: [IncomingCallEvent];
  onMemoryFull: [MemoryFullEvent];
  onNewIncomingUSSD: [IncomingUssdEvent];
  job: [CommandQueueItem];
  idle: [];
}

class CommandQueueItem extends EventEmitter<CommandQueueEvents> {
  public command: string;
  public callback: LegacyCallback<QueueResult>;
  public add_time: Date;
  public execute_time?: Date;
  public end_time?: Date;
  public id: number;
  public timeout: number | false;
  public inProgress: boolean;
  public logic: (newpart: string) => CommandLogicResult<QueueResult> | void;
  public messageID?: string;
  public message?: string;
  public recipient?: string;
  public status?: string;

  public constructor(id: number, command: string, callback: LegacyCallback<QueueResult>, timeout: number | false, inProgress: boolean) {
    super();
    this.id = id;
    this.command = command;
    this.callback = callback;
    this.add_time = new Date();
    this.timeout = timeout;
    this.inProgress = inProgress;
    this.logic = (newpart) => {
      const commandName = command.match(/^AT([^?= ]+)[?= ]?/i);
      if (commandName?.[1] && newpart.startsWith(commandName[1])) {
        return {
          resultData: success("executeCommand", { result: newpart.substring(commandName[1].length + 1) }),
          returnResult: true
        };
      }
      if (newpart.includes("OK")) {
        return {
          resultData: success("executeCommand", { result: "OK" }),
          returnResult: true
        };
      }
      if (newpart.includes("ERROR")) {
        return {
          resultData: failure("executeCommand", `Execute Command returned Error: ${newpart}`, "ERROR"),
          returnResult: true
        };
      }
      return undefined;
    };
  }
}

const NOOP_LOGGER: LoggerLike = { debug: () => undefined };
const PDU_LINE_PATTERN = /^[0-9A-Fa-f]{15,}$/;

const success = <TRequest extends string, TData>(request: TRequest, data: TData): CommandSuccess<TRequest, TData> => ({
  status: "success",
  request,
  data
});

const failure = <TRequest extends string, TData = string>(
  request: TRequest,
  data?: TData,
  status: Exclude<ResultStatus, "success"> = "ERROR",
  error?: unknown
): CommandFailure<TRequest, TData> => ({
  status,
  request,
  data,
  error
});

const parseQuoted = (value: string): string | undefined => {
  const match = /"(.*?)"/.exec(value);
  return match?.[1];
};

const splitLines = (buffer: string): { lines: string[]; remainder: string } => {
  const parts = buffer.split(/\r\n|\n|\r/);
  const remainder = parts.pop() ?? "";
  return {
    lines: parts.filter((line) => line.length > 0),
    remainder
  };
};

class Modem extends EventEmitter<ModemEvents> {
  public queue: CommandQueueItem[] = [];
  public jobID = 1;
  public isLocked = false;
  public isOpened = false;
  public modemMode = 0;
  public tempConcatenatedMessages: Record<number, SmsMessage[]> = {};
  public device = "";
  public pin = "";
  public customInitCommand = "";
  public cnmiCommand = "AT+CNMI=2,1,0,2,1";
  public incomingSMSIndication = true;
  public incomingSMSIndicationDelay = 10000;
  public incomingSMSIndicationTimeoutsByReference = new Map<number, PendingIncomingSmsResult>();
  public logger: LoggerLike = NOOP_LOGGER;
  public autoDeleteOnReceive = false;
  public enableConcatenation = false;
  public incomingCallIndication = false;
  public port?: SerialPortInstance;
  public sendUSSD?: (command: string, callback?: LegacyCallback<GenericStatusResult>, timeout?: number) => Promise<GenericStatusResult> | void;

  private readonly SerialPortCtor: SerialPortCtor;
  private readonly modemListeners: CustomModemListener[] = [];
  private readonly timeouts = new Map<number, TimeoutHandle>();
  private incomingBuffer = "";
  private dataListenerAttached = false;

  public constructor(SerialPortClass: SerialPortCtor) {
    super();
    this.SerialPortCtor = SerialPortClass;
    installUssdSupport(this as unknown as Parameters<typeof installUssdSupport>[0]);
    patchDecode7Bit();
  }

  public addModemListener(listener: CustomModemListener): void {
    if (typeof listener.match !== "function") {
      throw new Error("match function is needed for the listener");
    }
    if (typeof listener.process !== "function") {
      throw new Error("process function is needed for the listener");
    }
    this.modemListeners.push(listener);
  }

  public close(callback?: NodeCallback<CloseResult>): Promise<CloseResult> | void {
    if (typeof callback !== "function") {
      return new Promise<CloseResult>((resolve, reject) => {
        this.close((error, result) => {
          if (error) {
            reject(error);
            return;
          }
          if (result) {
            resolve(result);
          }
        });
      });
    }

    const result = success("disconnectModem", {
      comName: this.device,
      status: "Closed" as const
    });

    if (!this.port) {
      callback(null, result);
      return;
    }

    this.port.close((error) => {
      if (error) {
        callback(error);
        return;
      }
      callback(null, result);
    });
  }

  public open(device: string, options?: ModemOpenOptions, callback?: NodeCallback<OpenResult>): Promise<OpenResult> | void {
    if (typeof callback !== "function") {
      return new Promise<OpenResult>((resolve, reject) => {
        this.open(device, options, (error, result) => {
          if (error) {
            reject(error);
            return;
          }
          if (result) {
            resolve(result);
          }
        });
      });
    }

    const openOptions = { path: device, ...(options ?? {}) } as ModemOpenOptions;
    const rawParser = (this.SerialPortCtor as SerialPortCtor & { raw?: unknown }).raw;
    if (rawParser !== undefined) {
      openOptions.parser = rawParser;
    }

    if (openOptions.autoDeleteOnReceive !== undefined) {
      this.autoDeleteOnReceive = openOptions.autoDeleteOnReceive;
      delete openOptions.autoDeleteOnReceive;
    }
    if (openOptions.enableConcatenation !== undefined) {
      this.enableConcatenation = openOptions.enableConcatenation;
      delete openOptions.enableConcatenation;
    }
    if (openOptions.incomingCallIndication !== undefined) {
      this.incomingCallIndication = openOptions.incomingCallIndication;
      delete openOptions.incomingCallIndication;
    }
    if (openOptions.incomingSMSIndication !== undefined) {
      this.incomingSMSIndication = openOptions.incomingSMSIndication;
      delete openOptions.incomingSMSIndication;
    }
    if (openOptions.incomingSMSIndicationDelay !== undefined) {
      this.incomingSMSIndicationDelay = openOptions.incomingSMSIndicationDelay;
      delete openOptions.incomingSMSIndicationDelay;
    }
    if (openOptions.pin?.length) {
      this.pin = openOptions.pin;
      delete openOptions.pin;
    }
    if (openOptions.customInitCommand?.length) {
      this.customInitCommand = openOptions.customInitCommand;
      delete openOptions.customInitCommand;
    }
    if (openOptions.cnmiCommand?.length) {
      this.cnmiCommand = openOptions.cnmiCommand;
      delete openOptions.cnmiCommand;
    }
    if (openOptions.logger) {
      this.logger = openOptions.logger;
      delete openOptions.logger;
    }
    this.port = new this.SerialPortCtor(openOptions as SerialPortOpenOptions<AutoDetectTypes>, (error) => {
      if (error) {
        callback(error);
        return;
      }

      this.isOpened = true;
      this.attachPortDataListener();

      const result = success("connectModem", {
        modem: this.port?.path ?? device,
        status: "Online"
      });

      this.device = device;
      this.emit("open", result);
      callback(null, result);
    });

    this.attachPortDataListener();

    this.port.on("open", () => {
      this.isOpened = true;
      this.attachPortDataListener();
    });

    this.port.on("close", () => {
      this.isOpened = false;
      this.emit("close", {
        modem: this.port?.path ?? this.device,
        status: "Offline"
      });
    });

    this.port.on("error", () => {
      this.emit("error", {
        modem: this.port?.path ?? this.device
      });
      this.isOpened = false;
    });
  }

  private attachPortDataListener(): void {
    if (!this.port || this.dataListenerAttached) {
      return;
    }
    this.port.on("data", this.dataReceived);
    this.dataListenerAttached = true;
  }

  public emitNewIncomingMessage(resultData: CommandSuccess<"readSMSById", SmsMessage[]>): void {
    resultData.data = this.arrangeMessages(resultData.data);
    this.emit("onNewMessageIndicator", resultData);
    this.emit("onNewMessage", resultData.data);
  }

  public emitDelayedNewIncomingMessageByReference(referenceNumber: number): void {
    const resultData = this.incomingSMSIndicationTimeoutsByReference.get(referenceNumber);
    this.incomingSMSIndicationTimeoutsByReference.delete(referenceNumber);
    if (!resultData) {
      return;
    }
    if (resultData.emitDelay) {
      clearTimeout(resultData.emitDelay);
      delete resultData.emitDelay;
    }
    this.emitNewIncomingMessage(resultData);
  }

  public readSMSById(id: number | string, callback?: LegacyCallback<ReadSmsResult>): Promise<ReadSmsResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand(`AT+CMGR=${id}`, (result, error) => {
        done(result as ReadSmsResult | undefined, error);
      }, true);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      let resultData: CommandSuccess<"readSMSById", SmsMessage[]> | undefined;
      item.logic = (newpart) => {
        if (!resultData) {
          resultData = success("readSMSById", []);
        }

        if (newpart.includes("+CMGR:")) {
          const parts = newpart.split(",");
          const statusToken = parts[0].replace("+CMGR: ", "");
          if (!Number.isNaN(Number(statusToken))) {
            resultData.data.push({
              index: parseInt(String(id), 10),
              msgStatus: parseInt(statusToken, 10),
              sender: null,
              message: null,
              dateTimeSent: null,
              header: emptyHeader()
            });
          } else {
            resultData.data.push({
              index: parseInt(String(id), 10),
              msgStatus: statusToken.replace(/"/g, ""),
              sender: parts[1]?.replace(/"/g, "") ?? null,
              message: null,
              dateTimeSent: `${parts[3]?.replace(/"/g, "") ?? ""}, ${parts[4]?.replace(/"/g, "") ?? ""}`,
              header: emptyHeader()
            });
          }
          return undefined;
        }

        if (PDU_LINE_PATTERN.test(newpart)) {
          const newMessage = pdu.parse(newpart);
          const lastMessage = resultData.data[resultData.data.length - 1];
          if (lastMessage) {
            resultData.data[resultData.data.length - 1] = this.processMessage(newMessage, lastMessage.index, lastMessage.index);
          }
          return undefined;
        }

        if ((newpart === ">" || newpart === "OK") && resultData) {
          resultData.data = this.arrangeMessages(resultData.data);
          if (this.autoDeleteOnReceive) {
            const lastMessage = resultData.data[resultData.data.length - 1];
            if (lastMessage) {
              void this.deleteMessage(lastMessage);
            }
          }
          return {
            resultData,
            returnResult: true
          };
        }

        if (newpart.includes("ERROR") || ((newpart === ">" || newpart === "OK") && !resultData)) {
          return {
            resultData: failure("readSMSById", `Cannot read SMS ${id}`),
            returnResult: true
          };
        }

        const lastMessage = resultData.data[resultData.data.length - 1];
        if (newpart.length >= 1 && lastMessage && Number.isNaN(Number(lastMessage.msgStatus))) {
          resultData.data[resultData.data.length - 1] = {
            sender: lastMessage.sender ?? null,
            message: newpart,
            index: parseInt(String(lastMessage.index), 10),
            msgStatus: lastMessage.msgStatus ?? null,
            dateTimeSent: lastMessage.dateTimeSent ?? null,
            header: emptyHeader()
          };
        }

        return undefined;
      };
    });
  }

  public checkSimMemory(callback?: LegacyCallback<SimMemoryResult>, priority = false): Promise<SimMemoryResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand('AT+CPMS="SM"', (result, error) => {
        done(result as SimMemoryResult | undefined, error);
      }, priority);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        if (newpart.trim().startsWith("+CPMS:")) {
          const parsedResult = this.parseSimCardResponse(newpart);
          return {
            resultData: parsedResult as SimMemoryResult,
            returnResult: true
          };
        }
        return undefined;
      };
    });
  }

  public initializeModem(callback?: LegacyCallback<GenericStatusResult>, priority = false, timeout = 30000): Promise<GenericStatusResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const sendAdditionalCommands = (): void => {
        const additional = this.executeCommand("AT+CMEE=1;+CREG=2", () => undefined, false, timeout);
        if (additional instanceof CommandQueueItem) {
          additional.logic = (newpart) => {
            if (newpart.trim() === ">" || newpart === "OK") {
              return {
                resultData: success("modemInitialized", "Modem Successfully Initialized"),
                returnResult: true
              };
            }
            if (newpart.includes("ERROR")) {
              return {
                resultData: failure("initializeModem", `Cannot Get Modem Initialized ${newpart}`),
                returnResult: true
              };
            }
            return undefined;
          };
        }

        if (this.customInitCommand.length) {
          const custom = this.executeCommand(this.customInitCommand, () => undefined, false, timeout);
          if (custom instanceof CommandQueueItem) {
            custom.logic = (newpart) => {
              if (newpart.trim() === ">" || newpart === "OK") {
                return {
                  resultData: success("modemInitialized", "Modem Successfully Initialized"),
                  returnResult: true
                };
              }
              if (newpart.includes("ERROR")) {
                return {
                  resultData: failure("initializeModem", `Cannot Get Modem Initialized ${newpart}`),
                  returnResult: true
                };
              }
              return undefined;
            };
          }
        }

        if (this.incomingCallIndication) {
          void this.enableCLIP(() => undefined);
        }
      };

      this.resetModem((resultCheck, error) => {
        if (error) {
          done(resultCheck, error);
          return;
        }

        this.enableEcho((_result, enableError) => {
          if (enableError) {
            done(resultCheck, enableError);
            return;
          }

          this.checkPINRequired((pinResult, pinError) => {
            if (!pinError && pinResult?.status === "success" && pinResult.data.pinNeeded && this.pin.length) {
              this.providePIN(this.pin, (_pinAck, provideError) => {
                if (!provideError) {
                  sendAdditionalCommands();
                }
                done(resultCheck, provideError);
              }, priority, timeout);
              return;
            }

            if (!pinError) {
              sendAdditionalCommands();
            }
            done(resultCheck, pinError);
          }, priority, timeout);
        }, priority, timeout);
      }, priority, timeout);
    });
  }

  public resetModem(callback?: LegacyCallback<GenericStatusResult>, priority = false, timeout = 30000): Promise<GenericStatusResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const runAttentionCheck = (): void => {
        const atItem = this.executeCommand("AT", (result, error) => {
          done(result as GenericStatusResult | undefined, error);
        }, priority, timeout, undefined, undefined, undefined, true);

        if (!(atItem instanceof CommandQueueItem)) {
          return;
        }

        atItem.logic = (newpart) => {
          if (newpart === ">" || newpart === "> " || newpart === "OK") {
            return {
              resultData: success("modemInitialized", "Modem Successfully Initialized"),
              returnResult: true
            };
          }
          if (newpart.includes("ERROR")) {
            return {
              resultData: failure("initializeModem", `Cannot Get Modem Initialized ${newpart}`),
              returnResult: true
            };
          }
          return undefined;
        };
      };

      const resetItem = this.executeCommand("ATZ", (result, error) => {
        if (error || (result && result.status !== "success")) {
          runAttentionCheck();
          return;
        }
        done(result as GenericStatusResult | undefined, undefined);
      }, priority, timeout, undefined, undefined, undefined, true);

      if (!(resetItem instanceof CommandQueueItem)) {
        return;
      }

      resetItem.logic = (newpart) => {
        if (newpart === ">" || newpart === "> " || newpart === "OK") {
          return {
            resultData: success("modemInitialized", "Modem Successfully Initialized"),
            returnResult: true
          };
        }
        if (newpart.includes("ERROR")) {
          return {
            resultData: failure("initializeModem", `Cannot Get Modem Initialized ${newpart}`),
            returnResult: true
          };
        }
        return undefined;
      };
    });
  }

  public enableEcho(callback?: LegacyCallback<GenericStatusResult>, priority = false, timeout = 30000): Promise<GenericStatusResult> | void {
    return this.simpleLegacyCommand(
      callback,
      "ATE1",
      () => success("enableEcho", "Modem Echo Successfully Activated"),
      (newpart) => failure("initializeModem", `Cannot Activate Modem Echo ${newpart}`),
      priority,
      timeout,
      true
    );
  }

  public checkModem(callback?: LegacyCallback<GenericStatusResult>, priority = false, timeout = 30000): Promise<GenericStatusResult> | void {
    return this.simpleLegacyCommand(
      callback,
      "AT",
      () => success("checkModem", "Modem Available"),
      (newpart) => failure("checkModem", `Cannot Communicate with Modem ${newpart}`),
      priority,
      timeout,
      true
    );
  }

  public setModemMode(
    callback?: LegacyCallback<GenericStatusResult> | boolean | SmsMode,
    priority?: boolean | SmsMode,
    timeout?: number | SmsMode,
    mode?: SmsMode
  ): Promise<GenericStatusResult> | void {
    if (callback !== undefined && typeof callback !== "function") {
      return this.setModemMode(undefined, callback as boolean | SmsMode, priority as number | SmsMode | undefined, timeout as SmsMode | undefined);
    }

    if (typeof timeout === "string") {
      mode = timeout;
    }
    if (typeof priority === "string") {
      mode = priority;
      priority = true;
    }

    const resolvedMode = mode;
    return this.withLegacyCallback(callback, (done) => {
      if (resolvedMode !== "PDU" && resolvedMode !== "SMS") {
        done(failure("modemMode", "Modem Failed to Changed Mode", "fail"));
        return;
      }

      this.modemMode = resolvedMode === "PDU" ? 0 : 1;

      const item = this.executeCommand(`AT+CMGF=${this.modemMode}`, (result, error) => {
        if (resolvedMode === "PDU" && !error && this.incomingSMSIndication) {
          void this.enableCNMI(() => undefined);
        }
        done(result as GenericStatusResult | undefined, error);
      }, false, 30000);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        const resultData = success("modemMode", this.modemMode === 0 ? "PDU_Mode" : "SMS_Mode");
        if (newpart === ">" || newpart === "OK") {
          return {
            resultData,
            returnResult: true
          };
        }
        return undefined;
      };
    });
  }

  public makeId(numOfCharacters: number): string {
    let text = "";
    const possible = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    for (let index = 0; index < numOfCharacters; index += 1) {
      text += possible.charAt(Math.floor(Math.random() * possible.length));
    }
    return text;
  }

  public sendSMS(number: string, message: string, alert = false, callback?: LegacyCallback<SendSmsResult>): Promise<SendSmsResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      try {
        if (!number || !message) {
          done(failure("sendSMS", undefined, "Error", "Missing Arguments"));
          return;
        }

        const messageID = this.makeId(25);
        const submit = pdu.Submit();
        submit.setAddress(number);
        submit.setData(message);
        if (alert) {
          submit.getDcs().setUseMessageClass(alert);
        }

        const parts = submit.getParts();
        for (let index = 0; index < parts.length; index += 1) {
          void this.executeCommand(`AT+CMGS=${parts[index].toString().length / 2 - 1}`, () => undefined, false, 100);
          const sendItem = this.executeCommand(`${parts[index].toString()}\x1a`, (data, error) => {
            if (!data) {
              return;
            }

            const channel = data.status === "fail" ? "onMessageSendingFailed" : "onMessageSent";
            if (index === parts.length - 1) {
              const payload: SendSmsResult = {
                status: data.status,
                request: "SendSMS",
                data: {
                  messageId: typeof data.data === "object" && data.data && "messageId" in data.data ? String((data.data as SmsSendData).messageId) : messageID,
                  message,
                  recipient: number,
                  response:
                    typeof data.data === "object" && data.data && "response" in data.data
                      ? String((data.data as SmsSendData).response)
                      : "Message Successfully Sent"
                }
              };
              this.emit(channel, payload);
              done(payload, error);
            }
          }, false, 30000, messageID, message, number, true);

          if (sendItem instanceof CommandQueueItem) {
            sendItem.status = "sendSMS";
          }
        }

        if ((done as { length?: number }).length === 1) {
          done(success("sendSMS", {
            messageId: messageID,
            response: "Successfully Sent to Message Queue"
          }));
        }
      } catch (error) {
        done(failure("sendSMS", undefined, "Error", error));
      }
    });
  }

  public checkPINRequired(callback?: LegacyCallback<PinCheckResult>, priority = false, timeout = 10000): Promise<PinCheckResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand("AT+CPIN?", (result, error) => {
        done(result as PinCheckResult | undefined, error);
      }, priority, timeout);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        if (newpart.startsWith("+CPIN:")) {
          return {
            resultData: success("checkPINRequired", {
              pinNeeded: !newpart.includes("READY")
            }),
            returnResult: true
          };
        }
        if (newpart.includes("ERROR")) {
          return {
            resultData: failure("checkPINRequired", undefined, "Error", newpart),
            returnResult: true
          };
        }
        return undefined;
      };
    });
  }

  public providePIN(pin: string, callback?: LegacyCallback<GenericStatusResult>, priority = false, timeout = 10000): Promise<GenericStatusResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand(`AT+CPIN=${pin}`, (result, error) => {
        done(result as GenericStatusResult | undefined, error);
      }, priority, timeout);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        if (newpart.includes("ERROR")) {
          return {
            resultData: failure("providePIN", undefined, "Error", newpart),
            returnResult: true
          };
        }
        return {
          resultData: success("providePIN", "success"),
          returnResult: true
        };
      };
    });
  }

  public deleteAllSimMessages(callback?: LegacyCallback<DeleteManyResult>, priority = false, timeout = 10000): Promise<DeleteManyResult> | void {
    return this.simpleLegacyCommand(callback, "AT+CMGD=1,4", () => success("deleteAllSimMessages", "success"), () => undefined, priority, timeout);
  }

  public deleteSimMessages(id: number | string, callback?: LegacyCallback<DeleteManyResult>, priority = false, timeout = 10000): Promise<DeleteManyResult> | void {
    return this.simpleLegacyCommand(callback, `AT+CMGD=${id}`, () => success("deleteSimMessages", "success"), () => undefined, priority, timeout);
  }

  public getModemSerial(callback?: LegacyCallback<ModemSerialResult>, priority = false, timeout = 10000): Promise<ModemSerialResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand("AT+CGSN", (result, error) => {
        done(result as ModemSerialResult | undefined, error);
      }, priority, timeout);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        if (/^\d+$/.test(newpart)) {
          return {
            resultData: success("getModemSerial", { modemSerial: newpart }),
            returnResult: true
          };
        }
        if (newpart.includes("ERROR")) {
          return {
            resultData: failure("getModemSerial", `Cannot Get Modem Serial Number ${newpart}`),
            returnResult: true
          };
        }
        return undefined;
      };
    });
  }

  public getNetworkSignal(callback?: LegacyCallback<NetworkSignalResult>, priority = false, timeout = 10000): Promise<NetworkSignalResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand("AT+CSQ", (result, error) => {
        done(result as NetworkSignalResult | undefined, error);
      }, priority, timeout);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        if (newpart.startsWith("+CSQ:")) {
          const signal = newpart.split(" ")[1]?.split(",") ?? [];
          const quality = signal[0] ?? "99";
          const qualityNumber = parseInt(quality, 10);
          return {
            resultData: success("getNetworkSignal", {
              signalQuality: quality,
              signalStrength: qualityNumber !== 99 ? 113 - qualityNumber * 2 : undefined
            }),
            returnResult: true
          };
        }
        if (newpart.includes("ERROR")) {
          return {
            resultData: failure("getNetworkSignal", `Cannot Get Signal ${newpart}`),
            returnResult: true
          };
        }
        return undefined;
      };
    });
  }

  public release(): void {
    this.incomingBuffer = "";
    this.isLocked = false;
    this.queue.shift();
  }

  public executeCommand(
    command: string,
    callback: LegacyCallback<QueueResult>,
    priority?: boolean,
    timeout?: number,
    messageID?: string,
    message?: string,
    recipient?: string,
    activateProcessing?: boolean
  ): CommandQueueItem | Record<string, never>;
  public executeCommand(
    command: string,
    callback?: undefined,
    priority?: boolean,
    timeout?: number,
    messageID?: string,
    message?: string,
    recipient?: string,
    activateProcessing?: boolean
  ): Promise<QueueResult | Record<string, never>>;
  public executeCommand(
    command: string,
    callback?: LegacyCallback<QueueResult>,
    priority = false,
    timeout = 60000,
    messageID?: string,
    message?: string,
    recipient?: string,
    activateProcessing = false
  ): CommandQueueItem | Record<string, never> | Promise<QueueResult | Record<string, never>> {
    if (typeof callback !== "function") {
      return new Promise<QueueResult | Record<string, never>>((resolve, reject) => {
        this.executeCommand(command, (result, error) => {
          if (error) {
            reject(error);
            return;
          }
          if (result) {
            resolve(result);
          }
        }, priority, timeout, messageID, message, recipient, activateProcessing);
      });
    }

    if (!this.isOpened) {
      this.emit("close", {
        modem: this.port?.path ?? this.device,
        status: "Offline"
      });
      return {};
    }

    const item = new CommandQueueItem(++this.jobID, command, callback, timeout || false, activateProcessing);
    if (messageID) {
      item.messageID = messageID;
      item.message = message;
      item.recipient = recipient;
      item.status = "sendSMS";
    }

    item.on("timeout", () => {
      callback(undefined, new Error(`timeout: \n${JSON.stringify({
        command: item.command,
        id: item.id,
        timeout: item.timeout,
        messageID: item.messageID,
        recipient: item.recipient
      })}`));
    });

    if (priority) {
      if (this.queue.length > 1) {
        this.queue.splice(2, 0, item);
      } else {
        this.queue.push(item);
      }
    } else {
      this.queue.push(item);
    }

    this.emit("job", item);
    process.nextTick(this.executeNext);
    return item;
  }

  public executeNext = (): void => {
    if (!this.isOpened) {
      this.emit("close", {
        modem: this.port?.path ?? this.device,
        status: "Offline"
      });
      return;
    }
    if (this.isLocked) {
      return;
    }

    const item = this.queue[0];
    if (!item) {
      this.emit("idle");
      return;
    }

    this.incomingBuffer = "";
    this.isLocked = true;
    item.execute_time = new Date();
    item.emit("start");

    if (item.timeout) {
      this.timeouts.set(
        item.id,
        setTimeout(() => {
          item.emit("timeout");
          this.clearQueueItemTimeout(item.id);
          this.release();
          this.executeNext();
        }, item.timeout)
      );
    }

    this.port?.write(`${item.command}\r`);
    this.logger.debug(`Modem Write: ${item.command}`);
  };

  public dataReceived = (buffer: Buffer): void => {
    this.incomingBuffer += buffer.toString();
    const parsed = splitLines(this.incomingBuffer);
    this.incomingBuffer = parsed.remainder;

    for (const newpart of parsed.lines) {
      this.logger.debug(`Modem Received: ${newpart}`);

      if (this.incomingSMSIndication && newpart.startsWith("+CMTI:")) {
        const id = newpart.split(",")[1];
        if (id) {
          this.readSMSById(id, (result, error) => {
            if (error || !result || result.status !== "success" || !Array.isArray(result.data)) {
              return;
            }

            let incomingResult = result as PendingIncomingSmsResult;
            const firstMessage = incomingResult.data[0];
            if (firstMessage?.udh) {
              const referenceNumber = firstMessage.udh.referenceNumber;
              const existing = this.incomingSMSIndicationTimeoutsByReference.get(referenceNumber);
              if (existing) {
                if (existing.emitDelay) {
                  clearTimeout(existing.emitDelay);
                  delete existing.emitDelay;
                }
                existing.data.push(...incomingResult.data);
                incomingResult = existing;
              }

              this.logger.debug(
                `Incoming multipart message delayed processing (reference=${referenceNumber}): ${incomingResult.data.length}/${firstMessage.udh.parts} received`
              );

              if (incomingResult.data.length !== firstMessage.udh.parts) {
                incomingResult.emitDelay = setTimeout(() => {
                  this.emitDelayedNewIncomingMessageByReference(referenceNumber);
                }, this.incomingSMSIndicationDelay);
                this.incomingSMSIndicationTimeoutsByReference.set(referenceNumber, incomingResult);
                return;
              }

              this.incomingSMSIndicationTimeoutsByReference.delete(referenceNumber);
            }

            this.emitNewIncomingMessage(incomingResult);
          });
        }
      } else if (this.incomingCallIndication && newpart.startsWith("+CLIP")) {
        const splittedNewpart = newpart.split(",");
        const number = parseQuoted(splittedNewpart[0]);
        if (number) {
          this.emit("onNewIncomingCall", {
            status: "Incoming Call",
            data: {
              number,
              numberingScheme: splittedNewpart[1] ?? ""
            }
          });
        }
      } else if (newpart.includes("^SMMEMFULL")) {
        void this.checkSimMemory();
      }

      for (const listener of this.modemListeners) {
        if (listener.match(newpart)) {
          listener.process(newpart);
        }
      }

      const current = this.queue[0];
      if (!current) {
        continue;
      }

      if (current.command.trim() === newpart.trim()) {
        current.inProgress = true;
        this.logger.debug(`Activate Message Processing for: ${newpart}`);
      }

      if (current.status === "sendSMS") {
        this.emit("onSendingMessage", {
          status: "Sending SMS",
          request: "sendingSMS",
          data: {
            messageId: current.messageID ?? "",
            message: current.message,
            recipient: current.recipient,
            response: "Message Currently Sending"
          }
        });
        current.status = "Sending SMS";
      }

      let resultData: QueueResult | undefined;
      let returnResult = false;

      if (current.command.startsWith("AT+CMGS") || PDU_LINE_PATTERN.test(current.command)) {
        resultData = success("SendSMS", {
          messageId: current.messageID ?? "",
          message: current.message,
          recipient: current.recipient,
          response: "Message Successfully Sent"
        });

        if (newpart === ">" || newpart === "OK") {
          returnResult = true;
        } else if (newpart.includes("ERROR")) {
          resultData = failure("SendSMS", {
            messageId: current.messageID ?? "",
            message: current.message,
            recipient: current.recipient,
            response: `Message Failed ${newpart}`
          }, "fail");
          returnResult = true;
        }
      } else if (current.logic && current.inProgress) {
        const logicResult = current.logic(newpart);
        if (logicResult) {
          resultData = logicResult.resultData;
          returnResult = logicResult.returnResult;
        }
      } else {
        this.logger.debug(`Ignore Data: ${newpart}`);
      }

      if (!returnResult || !current.inProgress || !resultData) {
        continue;
      }

      current.end_time = new Date();
      this.clearQueueItemTimeout(current.id);
      const callback = current.callback;
      this.release();

      setImmediate(() => {
        callback(resultData);
      });

      this.executeNext();
    }
  };

  public parseSimCardResponse(newpart: string, callback?: (result: SimMemoryResult) => void): SimMemoryResult | void {
    const tokens = newpart.split(" ")[1]?.split(",") ?? [];
    const simCardCheck = {
      used: parseInt(tokens[0] ?? "0", 10),
      total: parseInt(tokens[1] ?? "0", 10)
    };

    if (simCardCheck.used === simCardCheck.total) {
      setImmediate(() => {
        this.emit("onMemoryFull", {
          status: "Memory Full",
          data: simCardCheck
        });
      });
    }

    const result = success("checkSimMemory", simCardCheck);
    if (callback) {
      callback(result);
      return;
    }
    return result;
  }

  public getOwnNumber(callback?: LegacyCallback<OwnNumberResult>, timeout = 10000): Promise<OwnNumberResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand("AT+CNUM", (result, error) => {
        done(result as OwnNumberResult | undefined, error);
      }, false, timeout);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        if (newpart.startsWith("+CNUM")) {
          const splitResult = newpart.split(",");
          const name = parseQuoted(splitResult[0]);
          const number = parseQuoted(splitResult[1] ?? "");
          if (name && number) {
            return {
              resultData: success("getOwnNumber", { name, number }),
              returnResult: true
            };
          }
        } else if (newpart.includes("ERROR")) {
          return {
            resultData: failure("getOwnNumber", `Cannot Get Sim Number ${newpart}`),
            returnResult: true
          };
        }
        return undefined;
      };
    });
  }

  public selectPhonebookStorage(memory: string, callback?: LegacyCallback<SelectPhonebookResult>, timeout = 10000): Promise<SelectPhonebookResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand(`AT+CPBS="${memory}"`, (result, error) => {
        done(result as SelectPhonebookResult | undefined, error);
      }, false, timeout);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        if (newpart === ">" || newpart === "OK") {
          return {
            resultData: success("selectPhonebookStorage", newpart),
            returnResult: true
          };
        }
        if (newpart.includes("ERROR")) {
          return {
            resultData: failure("selectPhonebookStorage", `Error on setting phonebook storage ${newpart}`),
            returnResult: true
          };
        }
        return undefined;
      };
    });
  }

  public writeToPhonebook(number: string, name: string, callback?: LegacyCallback<WritePhonebookResult>, timeout = 10000): Promise<WritePhonebookResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand(`AT+CPBW=1,"${number}",129,"${name}"`, (result, error) => {
        done(result as WritePhonebookResult | undefined, error);
      }, false, timeout);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        if (newpart === ">" || newpart === "OK") {
          return {
            resultData: success("writeToPhonebook", newpart),
            returnResult: true
          };
        }
        if (newpart.includes("ERROR")) {
          return {
            resultData: failure("writeToPhonebook", `Cannot Write To Phonebook ${newpart}`),
            returnResult: true
          };
        }
        return undefined;
      };
    });
  }

  public setOwnNumber(number: string, callback?: LegacyCallback<SetOwnNumberResult>, name = "OwnNumber", timeout = 10000): Promise<SetOwnNumberResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      this.selectPhonebookStorage("ON", (result, error) => {
        if (error) {
          done(undefined, error);
          return;
        }
        if (result?.status === "success" && result.data === "OK") {
          this.writeToPhonebook(number, name, (writeResult, writeError) => {
            done(writeResult, writeError);
          }, timeout);
        }
      }, timeout);
    });
  }

  public getSimInbox(callback?: LegacyCallback<GetSimInboxResult>, timeout = 15000): Promise<GetSimInboxResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand(this.modemMode === 0 ? "AT+CMGL=4" : 'AT+CMGL="ALL"', (result, error) => {
        done(result as GetSimInboxResult | undefined, error);
      }, false, timeout);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      let resultData: CommandSuccess<"getSimInbox", SmsMessage[]> | undefined;
      item.logic = (newpart) => {
        if (!resultData) {
          resultData = success("getSimInbox", []);
        }

        if (newpart.includes("+CMGL:")) {
          const parts = newpart.split(",");
          if (!Number.isNaN(Number(parts[1]))) {
            resultData.data.push({
              index: parseInt(parts[0].replace("+CMGL: ", ""), 10),
              msgStatus: parseInt(parts[1], 10),
              sender: null,
              message: null,
              dateTimeSent: null,
              header: emptyHeader()
            });
          } else {
            resultData.data.push({
              index: parseInt(parts[0].replace("+CMGL: ", ""), 10),
              msgStatus: parts[1]?.replace(/"/g, "") ?? null,
              sender: parts[2]?.replace(/"/g, "") ?? null,
              message: null,
              dateTimeSent: `${parts[4]?.replace(/"/g, "") ?? ""}, ${parts[5]?.replace(/"/g, "") ?? ""}`,
              header: emptyHeader()
            });
          }
          return undefined;
        }

        if (PDU_LINE_PATTERN.test(newpart)) {
          const newMessage = pdu.parse(newpart);
          const lastMessage = resultData.data[resultData.data.length - 1];
          if (lastMessage) {
            resultData.data[resultData.data.length - 1] = this.processMessage(newMessage, lastMessage.index, lastMessage.index);
          }
          return undefined;
        }

        if ((newpart === ">" || newpart === "OK") && resultData) {
          resultData.data = this.arrangeMessages(resultData.data);
          return {
            resultData,
            returnResult: true
          };
        }

        if (newpart.includes("ERROR")) {
          return {
            resultData: failure("getSimInbox", `Cannot Get Sim Inbox ${newpart}`),
            returnResult: true
          };
        }

        const lastMessage = resultData.data[resultData.data.length - 1];
        if (newpart.length >= 1 && lastMessage && Number.isNaN(Number(lastMessage.msgStatus))) {
          resultData.data[resultData.data.length - 1] = {
            sender: lastMessage.sender ?? null,
            message: newpart,
            index: parseInt(String(lastMessage.index), 10),
            msgStatus: lastMessage.msgStatus ?? null,
            dateTimeSent: lastMessage.dateTimeSent ?? null,
            header: emptyHeader()
          };
        }

        return undefined;
      };
    });
  }

  public deleteMessage(message: SmsMessage, callback?: LegacyCallback<DeleteMessageResult | DeleteManyResult>, timeout = 10000): Promise<DeleteMessageResult | DeleteManyResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      if (this.enableConcatenation && message.udhs?.length) {
        const indexes = [...message.udhs].map((part) => part.index).sort((left, right) => right - left);
        const responses = {
          deleted: [] as GenericStatusResult[],
          errors: [] as Array<Error | CommandFailure<string>>
        };

        indexes.forEach((index, currentIndex) => {
          this.deleteSimMessages(index, (result, error) => {
            if (error) {
              responses.errors.push(error);
            } else if (result) {
              responses.deleted.push(result as GenericStatusResult);
            }

            if (currentIndex === indexes.length - 1) {
              if (responses.errors.length > 0) {
                done(failure("deleteMessage", responses, "ERROR"));
                return;
              }
              done(success("deleteMessage", responses));
            }
          }, false, timeout);
        });
        return;
      }

      this.deleteSimMessages(message.index, (result, error) => {
        done(result as DeleteManyResult | undefined, error);
      }, false, timeout);
    });
  }

  public enableCLIP(callback?: LegacyCallback<EnableClipResult>, timeout = 1000): Promise<EnableClipResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand("AT+CLIP=1", (result, error) => {
        done(result as EnableClipResult | undefined, error);
      }, false, timeout);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        if (newpart === ">" || newpart === "OK") {
          return {
            resultData: success("enableCLIP", "OK"),
            returnResult: true
          };
        }
        if (newpart.includes("ERROR")) {
          return {
            resultData: failure("enableCLIP", `Error on enabling CLIP ${newpart}`),
            returnResult: true
          };
        }
        return undefined;
      };
    });
  }

  public enableCNMI(callback?: LegacyCallback<EnableCnmiResult>, timeout = 1000): Promise<EnableCnmiResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand(this.cnmiCommand, (result, error) => {
        done(result as EnableCnmiResult | undefined, error);
      }, false, timeout);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        if (newpart === ">" || newpart === "OK") {
          return {
            resultData: success("enableCNMI", "OK"),
            returnResult: true
          };
        }
        if (newpart.includes("ERROR")) {
          return {
            resultData: failure("enableCNMI", `Error on enabling CNMI ${newpart}`),
            returnResult: true
          };
        }
        return undefined;
      };
    });
  }

  public hangupCall(callback?: LegacyCallback<HangupCallResult>, timeout = 1000): Promise<HangupCallResult> | void {
    return this.withLegacyCallback(callback, (done) => {
      const tryAth = (): void => {
        const fallbackItem = this.executeCommand("ATH", (result, error) => {
          done(result as HangupCallResult | undefined, error);
        }, true, timeout);

        if (!(fallbackItem instanceof CommandQueueItem)) {
          return;
        }

        fallbackItem.logic = (newpart) => {
          if (newpart === ">" || newpart === "OK") {
            return {
              resultData: success("hangupCall", newpart),
              returnResult: true
            };
          }
          if (newpart.includes("ERROR")) {
            return {
              resultData: failure("hangupCall", `Cannot hangup call ${newpart}`, "fail"),
              returnResult: true
            };
          }
          return undefined;
        };
      };

      const item = this.executeCommand("AT+CHUP", (result, error) => {
        if (error || (result && result.status !== "success")) {
          tryAth();
          return;
        }
        done(result as HangupCallResult | undefined, undefined);
      }, true, timeout);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        if (newpart === ">" || newpart === "OK") {
          return {
            resultData: success("hangupCall", newpart),
            returnResult: true
          };
        }
        if (newpart.includes("ERROR")) {
          return {
            resultData: failure("hangupCall", `Cannot hangup call ${newpart}`, "fail"),
            returnResult: true
          };
        }
        return undefined;
      };
    });
  }

  public processMessage(message: ReturnType<typeof pdu.parse>, messageIndex: number, messageStatus: number): SmsMessage {
    const data = message.getData();
    const parts = data.getParts();
    const header = parts[0]?.getHeader();

    const newMessage: SmsMessage = {
      sender: message.getAddress().getPhone() ?? null,
      message: data.getText() ?? null,
      index: messageIndex,
      msgStatus: messageStatus,
      dateTimeSent: message.getScts() ? new Date(message.getScts()!.getIsoString()) : null,
      header: {
        encoding: this.getEncoding(message.getDcs()._dataEncoding) ?? null,
        smsc: message.getSca().getPhone() ?? null,
        smscType: this.getType(message.getSca().getType().getType()) ?? null,
        smscPlan: this.getPlan(message.getSca().getType().getPlan()) ?? null
      }
    };

    if (header) {
      newMessage.udh = {
        referenceNumber: header.getPointer(),
        parts: header.getSegments(),
        part: header.getCurrent()
      };
    }

    return newMessage;
  }

  public arrangeMessages(messageResult: SmsMessage[]): SmsMessage[] {
    if (!this.enableConcatenation) {
      return messageResult;
    }

    const newMessageResult: SmsMessage[] = [];
    messageResult.forEach((message) => {
      if (message.udh) {
        this.processConcatenatedMessage(newMessageResult, message);
      } else {
        newMessageResult.push(message);
      }
    });
    return newMessageResult;
  }

  public processConcatenatedMessage(newMessageResult: SmsMessage[], message: SmsMessage): void {
    if (!message.udh) {
      newMessageResult.push(message);
      return;
    }

    const target = newMessageResult.find((entry) => entry.udh?.referenceNumber === message.udh?.referenceNumber);
    if (target && target.udhs) {
      target.udhs.push({
        index: message.index,
        message: message.message,
        part: message.udh.part
      });
      target.udhs.sort((left, right) => left.part - right.part);
      target.message = target.udhs.map((entry) => entry.message ?? "").join("");
      return;
    }

    newMessageResult.push({
      sender: message.sender,
      index: message.index,
      message: message.message,
      msgStatus: message.msgStatus,
      dateTimeSent: message.dateTimeSent,
      header: { ...message.header },
      udh: { ...message.udh },
      udhs: [
        {
          index: message.index,
          message: message.message,
          part: message.udh.part
        }
      ]
    });
  }

  public getEncoding(encoding: number): Encoding {
    switch (encoding) {
      case 8:
        return "16bit";
      case 4:
        return "8bit";
      case 0:
      default:
        return "7bit";
    }
  }

  public getType(type: number): ModemTypeName {
    switch (type) {
      case 0x01:
        return "INTERNATIONAL";
      case 0x02:
        return "NATIONAL";
      case 0x03:
        return "ACCEPTER_INTO_NET";
      case 0x04:
        return "SUBSCRIBER_NET";
      case 0x05:
        return "ALPHANUMERICAL";
      case 0x06:
        return "TRIMMED";
      case 0x07:
        return "RESERVED";
      case 0x00:
      default:
        return "UNKNOWN";
    }
  }

  public getPlan(plan: number): ModemPlanName {
    switch (plan) {
      case 0x01:
        return "ISDN";
      case 0x02:
        return "X_121";
      case 0x03:
        return "TELEX";
      case 0x08:
        return "NATIONAL";
      case 0x09:
        return "INDIVIDUAL";
      case 0x0a:
        return "ERMES";
      case 0x0f:
        return "RESERVED";
      case 0x00:
      default:
        return "UNKNOWN";
    }
  }

  private clearQueueItemTimeout(id: number): void {
    const timeout = this.timeouts.get(id);
    if (timeout) {
      clearTimeout(timeout);
      this.timeouts.delete(id);
    }
  }

  private withLegacyCallback<T>(callback: LegacyCallback<T> | undefined, executor: (done: LegacyCallback<T>) => void): Promise<T> | void {
    if (typeof callback === "function") {
      executor(callback);
      return;
    }

    return new Promise<T>((resolve, reject) => {
      executor((result, error) => {
        if (error) {
          reject(error);
          return;
        }
        if (result !== undefined) {
          resolve(result);
        }
      });
    });
  }

  private simpleLegacyCommand<T extends QueueResult>(
    callback: LegacyCallback<T> | undefined,
    command: string,
    onSuccess: (newpart: string) => T | undefined,
    onError: (newpart: string) => T | undefined,
    priority = false,
    timeout = 10000,
    activateProcessing = false
  ): Promise<T> | void {
    return this.withLegacyCallback(callback, (done) => {
      const item = this.executeCommand(command, (result, error) => {
        done(result as T | undefined, error);
      }, priority, timeout, undefined, undefined, undefined, activateProcessing);

      if (!(item instanceof CommandQueueItem)) {
        return;
      }

      item.logic = (newpart) => {
        const successResult = newpart === ">" || newpart === "> " || newpart === "OK" ? onSuccess(newpart) : undefined;
        if (successResult) {
          return {
            resultData: successResult,
            returnResult: true
          };
        }

        if (newpart.includes("ERROR")) {
          const errorResult = onError(newpart);
          if (errorResult) {
            return {
              resultData: errorResult,
              returnResult: true
            };
          }
        }

        return undefined;
      };
    });
  }
}

const emptyHeader = (): SmsHeader => ({
  encoding: null,
  smsc: null,
  smscType: null,
  smscPlan: null
});

let decode7BitPatched = false;
const patchDecode7Bit = (): void => {
  if (decode7BitPatched) {
    return;
  }

  decode7BitPatched = true;
  const helper = Helper as typeof Helper & { decode7Bit: (text: string, inLen?: number, alignBits?: number) => string };
  helper.decode7Bit = (text, inLen, alignBits) => {
    const ret: number[] = [];
    const data = Buffer.from(text, "hex");
    let dataPos = 0;
    let buffer = 0;
    let bufferLength = 0;
    let inputDone = 0;
    let inExt = false;

    if (alignBits && data.length) {
      const normalizedAlignBits = alignBits % 7;
      buffer = data[dataPos++] ?? 0;
      buffer >>= normalizedAlignBits;
      bufferLength = 8 - normalizedAlignBits;
    }

    while (true) {
      if (bufferLength < 7) {
        if (dataPos === data.length) {
          break;
        }
        buffer |= (data[dataPos++] ?? 0) << bufferLength;
        bufferLength += 8;
      }

      const digit = buffer & 0x7f;
      buffer >>= 7;
      bufferLength -= 7;
      inputDone += 1;

      if (digit % 128 === 27) {
        inExt = true;
      } else {
        let code = 0;
        if (inExt) {
          code = helper.EXTENDED_TABLE.charCodeAt(digit);
          inExt = false;
        } else {
          code = helper.ALPHABET_7BIT.charCodeAt(digit);
        }

        if (code < 0x80) {
          ret.push(code);
        } else if (code < 0x800) {
          ret.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        } else {
          ret.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        }
      }

      if (inLen === undefined) {
        if (dataPos === data.length && bufferLength === 7 && !buffer) {
          break;
        }
      } else if (inputDone >= inLen) {
        break;
      }
    }

    return Buffer.from(ret).toString();
  };
};

export default Modem;

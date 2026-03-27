import serialportgsm from "serialport-gsm-ts";

const PORT = "COM15";
const BAUD_RATE = 9600;
const MODEM_MODE = "PDU" as const;
const SMS_RECIPIENT = "+91XXXXXXXXXX";
const SMS_TEXT = "serialport-gsm-ts TypeScript example";
const OWN_NUMBER_NAME = "Adil Shaikh";
const PHONEBOOK_NUMBER = "+91XXXXXXXXXX";
const USSD_CODE = "*123#";
const CUSTOM_COMMAND = "AT^GETPORTMODE";
const CUSTOM_MULTILINE_COMMAND = "AT^SETPORT=?";

const RUN_SEND_SMS = true;
const RUN_SEND_USSD = true;
const RUN_SET_OWN_NUMBER = false;
const RUN_PHONEBOOK_WRITE = false;
const RUN_DELETE_FIRST_INBOX_MESSAGE = false;
const RUN_DELETE_ALL_MESSAGES = false;
const RUN_HANGUP_CALL = true;
const RUN_PROVIDE_PIN = false;
const PIN_CODE = "";

const gsmModem = serialportgsm.Modem();
const options = {
  baudRate: BAUD_RATE,
  dataBits: 8 as const,
  parity: "none" as const,
  stopBits: 1 as const,
  xon: false,
  rtscts: false,
  xoff: false,
  xany: false,
  autoDeleteOnReceive: false,
  enableConcatenation: true,
  incomingCallIndication: true,
  incomingSMSIndication: true,
  pin: "",
  customInitCommand: "",
  cnmiCommand: "AT+CNMI=2,1,0,2,1",
  // logger: console
};

const logSection = (title: string): void => {
  console.log(`\n=== ${title} ===`);
};

const logResult = (label: string, value: unknown): void => {
  console.log(label, JSON.stringify(value, null, 2));
};

const expectResult = async <T>(value: Promise<T> | void, label: string): Promise<T> => {
  const resolved = await value;
  if (resolved === undefined) {
    throw new Error(`${label} returned no result`);
  }
  return resolved;
};

const runCustomMultilineCommand = async (): Promise<unknown> => {
  return new Promise((resolve, reject) => {
    const commandParser = gsmModem.executeCommand(CUSTOM_MULTILINE_COMMAND, (result, error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(result);
    });

    if (!("logic" in commandParser)) {
      reject(new Error("Custom command parser could not be initialized"));
      return;
    }

    const portList: Record<string, string> = {};
    commandParser.logic = (dataLine) => {
      if (dataLine.startsWith("^SETPORT:")) {
        const arr = dataLine.split(":");
        portList[arr[1] ?? ""] = arr[2]?.trim() ?? "";
        return undefined;
      }

      if (dataLine.includes("OK")) {
        return {
          resultData: {
            status: "success" as const,
            request: "executeCommand" as const,
            data: { result: portList }
          },
          returnResult: true
        };
      }

      if (dataLine.includes("ERROR") || dataLine.includes("COMMAND NOT SUPPORT")) {
        return {
          resultData: {
            status: "ERROR" as const,
            request: "executeCommand" as const,
            data: `Execute Command returned Error: ${dataLine}`
          },
          returnResult: true
        };
      }

      return undefined;
    };
  });
};

const attachListeners = (): void => {
  gsmModem.on("open", (data) => logResult("Listener open", data));
  gsmModem.on("close", (data) => logResult("Listener close", data));
  gsmModem.on("error", (data) => logResult("Listener error", data));
  gsmModem.on("job", (data) => logResult("Listener job", { id: data.id, command: data.command, timeout: data.timeout }));
  gsmModem.on("idle", () => console.log("Listener idle"));
  gsmModem.on("onSendingMessage", (data) => logResult("Listener onSendingMessage", data));
  gsmModem.on("onMessageSent", (data) => logResult("Listener onMessageSent", data));
  gsmModem.on("onMessageSendingFailed", (data) => logResult("Listener onMessageSendingFailed", data));
  gsmModem.on("onNewMessageIndicator", (data) => logResult("Listener onNewMessageIndicator", data));
  gsmModem.on("onNewMessage", (data) => logResult("Listener onNewMessage", data));


  gsmModem.on("onNewIncomingCall", (data) => {
    logResult("Listener onNewIncomingCall", data);

    void (async () => {
      try {
        const result = await expectResult(gsmModem.hangupCall(), "hangupCall");
        logResult("hangupCall", result);
        console.info("Call is terminated by system");
      } catch (error) {
        console.error("hangupCall failed:", error);
      }
    })();
  });


  gsmModem.on("onMemoryFull", (data) => logResult("Listener onMemoryFull", data));
  gsmModem.on("onNewIncomingUSSD", (data) => logResult("Listener onNewIncomingUSSD", data));

  gsmModem.addModemListener({
    match: (line) => line.startsWith("^BOOT:") || line.startsWith("^MODE:"),
    process: (line) => {
      console.log("Custom modem listener matched:", line);
    }
  });
};

const run = async (): Promise<void> => {
  attachListeners();

  logSection("List Ports");
  logResult("Available ports", await serialportgsm.list());

  logSection("Open");
  await gsmModem.open(PORT, options);
  console.log(`Opening modem on ${PORT} at ${BAUD_RATE} baud`);

  logSection("Initialize");
  logResult("initializeModem", await expectResult(gsmModem.initializeModem(), "initializeModem"));

  logSection("Basic Checks");
  logResult("checkModem", await expectResult(gsmModem.checkModem(undefined, false, 5000), "checkModem"));
  logResult("enableEcho", await expectResult(gsmModem.enableEcho(), "enableEcho"));
  logResult("checkPINRequired", await expectResult(gsmModem.checkPINRequired(), "checkPINRequired"));

  if (RUN_PROVIDE_PIN && PIN_CODE) {
    logResult("providePIN", await expectResult(gsmModem.providePIN(PIN_CODE), "providePIN"));
  } else {
    console.log("Skipping providePIN");
  }

  logSection("Mode and Notifications");
  logResult("setModemMode", await expectResult(gsmModem.setModemMode(undefined, true, 30000, MODEM_MODE), "setModemMode"));
  logResult("enableCLIP", await expectResult(gsmModem.enableCLIP(), "enableCLIP"));
  logResult("enableCNMI", await expectResult(gsmModem.enableCNMI(), "enableCNMI"));

  logSection("Device Info");
  logResult("getNetworkSignal", await expectResult(gsmModem.getNetworkSignal(), "getNetworkSignal"));
  logResult("getModemSerial", await expectResult(gsmModem.getModemSerial(), "getModemSerial"));

  try {
    logResult("getOwnNumber", await expectResult(gsmModem.getOwnNumber(), "getOwnNumber"));
  } catch (error) {
    console.log("getOwnNumber may not be supported on this SIM/modem:", String(error));
  }

  logSection("Phonebook");
  logResult("selectPhonebookStorage", await expectResult(gsmModem.selectPhonebookStorage("ON"), "selectPhonebookStorage"));



  if (RUN_SET_OWN_NUMBER) {
    logResult("setOwnNumber", await expectResult(gsmModem.setOwnNumber(PHONEBOOK_NUMBER, undefined, OWN_NUMBER_NAME), "setOwnNumber"));
  } else {
    console.log("Skipping setOwnNumber");
  }

  logSection("SIM");
  logResult("checkSimMemory", await expectResult(gsmModem.checkSimMemory(), "checkSimMemory"));
  const inboxResult = await expectResult(gsmModem.getSimInbox(), "getSimInbox");
  logResult("getSimInbox", inboxResult);

  if (inboxResult.status === "success" && Array.isArray(inboxResult.data) && inboxResult.data.length > 0) {
    const firstMessage = inboxResult.data[0];
    logResult("readSMSById", await expectResult(gsmModem.readSMSById(firstMessage.index), "readSMSById"));

    if (RUN_DELETE_FIRST_INBOX_MESSAGE) {
      logResult("deleteMessage", await expectResult(gsmModem.deleteMessage(firstMessage), "deleteMessage"));
      logResult("deleteSimMessages", await expectResult(gsmModem.deleteSimMessages(firstMessage.index), "deleteSimMessages"));
    } else {
      console.log("Skipping deleteMessage/deleteSimMessages");
    }
  } else {
    console.log("Inbox is empty, skipping readSMSById and deleteMessage");
  }

  if (RUN_DELETE_ALL_MESSAGES) {
    logResult("deleteAllSimMessages", await expectResult(gsmModem.deleteAllSimMessages(), "deleteAllSimMessages"));
  } else {
    console.log("Skipping deleteAllSimMessages");
  }

  logSection("Commands");
  logResult("executeCommand", await expectResult(gsmModem.executeCommand(CUSTOM_COMMAND), "executeCommand"));
  try {
    logResult("executeCommand multiline", await runCustomMultilineCommand());
  } catch (error) {
    console.log("Custom multiline command failed or is unsupported:", String(error));
  }

  logSection("Optional Network Actions");
  if (RUN_SEND_USSD && gsmModem.sendUSSD) {
    logResult("sendUSSD", await expectResult(gsmModem.sendUSSD(USSD_CODE), "sendUSSD"));
  } else {
    console.log("Skipping sendUSSD");
  }

  if (RUN_SEND_SMS) {
    logResult("sendSMS", await expectResult(gsmModem.sendSMS(SMS_RECIPIENT, SMS_TEXT, false), "sendSMS"));
  } else {
    console.log("Skipping sendSMS");
  }

  if (RUN_HANGUP_CALL) {
    logResult("hangupCall", await expectResult(gsmModem.hangupCall(), "hangupCall"));
  } else {
    console.log("Skipping hangupCall");
  }
};

run().catch((error) => {
  console.error("Example failed:", error);
  process.exitCode = 1;
});

const shutdown = async (): Promise<void> => {
  logSection("Close");
  try {
    logResult("close", await expectResult(gsmModem.close(), "close"));
  } catch (error) {
    console.log("close failed:", String(error));
  } finally {
    process.exit();
  }
};

process.on("SIGINT", () => {
  void shutdown();
});

process.on("SIGTERM", () => {
  void shutdown();
});

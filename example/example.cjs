const serialportgsm = require("serialport-gsm");

const portPath = process.env.GSM_PORT || process.argv[2] || "COM15";
const baudRate = Number(process.env.GSM_BAUD || process.argv[3] || 9600);

const gsmModem = serialportgsm.Modem();
const options = {
  baudRate,
  dataBits: 8,
  parity: "none",
  stopBits: 1,
  xon: false,
  rtscts: false,
  xoff: false,
  xany: false,
  autoDeleteOnReceive: true,
  enableConcatenation: true,
  incomingCallIndication: true,
  incomingSMSIndication: true,
  pin: "",
  logger: console
};

const testRecipient = process.env.GSM_TO || process.argv[4] || "";
const testMessage = process.env.GSM_MESSAGE || "serialport-gsm test message";

console.log(`Opening modem on ${portPath} at ${baudRate} baud`);

gsmModem.on("open", () => {
  console.log("Modem opened");

  gsmModem.initializeModem((msg, err) => {
    if (err) {
      console.error("Failed to initialize modem", err);
      return;
    }

    console.log("Modem initialized", msg);

    gsmModem.setModemMode((modeMsg, modeErr) => {
      if (modeErr) {
        console.error("Failed to set modem mode", modeErr);
        return;
      }

      console.log("Modem ready", modeMsg);

      gsmModem.getNetworkSignal((signalMsg, signalErr) => {
        if (signalErr) {
          console.error("Failed to get network signal", signalErr);
        } else {
          console.log("Network signal", signalMsg);
        }
      });

      gsmModem.getModemSerial((serialMsg, serialErr) => {
        if (serialErr) {
          console.error("Failed to get modem serial", serialErr);
        } else {
          console.log("Modem serial", serialMsg);
        }
      });

      gsmModem.getOwnNumber((numberMsg, numberErr) => {
        if (numberErr) {
          console.error("Failed to get own number", numberErr);
        } else {
          console.log("Own number", numberMsg);
        }
      });

      gsmModem.checkSimMemory((memoryMsg, memoryErr) => {
        if (memoryErr) {
          console.error("Failed to get SIM memory", memoryErr);
        } else {
          console.log("SIM memory", memoryMsg);
        }
      });

      gsmModem.getSimInbox((inboxMsg, inboxErr) => {
        if (inboxErr) {
          console.error("Failed to get SIM inbox", inboxErr);
        } else {
          console.log("SIM inbox", inboxMsg);
        }
      });

      if (testRecipient) {
        gsmModem.sendSMS(testRecipient, testMessage, false, (result) => {
          console.log("SMS sent result:", result);
        });
      } else {
        console.log("No GSM_TO or 4th CLI arg provided, skipping test SMS send");
      }
    }, "PDU");
  });
});

gsmModem.on("onSendingMessage", (data) => {
  console.log("Sending message", data);
});

gsmModem.on("onNewMessageIndicator", (data) => {
  console.log("New message indicator", data);
});

gsmModem.on("onNewMessage", (data) => {
  console.log("New message", data);
});

gsmModem.on("close", (data) => {
  console.log("Event Close:", data);
});

gsmModem.on("error", (data) => {
  console.log("Event Error:", data);
});

gsmModem.open(portPath, options, (err) => {
  if (err) {
    console.error("Failed to open port", err);
  }
});

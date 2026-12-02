
import mongoose from "mongoose";

const isAtlasSeedListUri = (uri) => {
  const match = /^mongodb:\/\/([^/?#]+)/i.exec(uri || "");
  if (!match) return false;

  const authority = match[1];
  const hostList = authority.slice(authority.lastIndexOf("@") + 1);
  const hosts = hostList.split(",");
  return hosts.length > 0 && hosts.every((hostAndPort) => {
    const hostname = hostAndPort.replace(/:\d+$/, "").toLowerCase();
    return hostname.endsWith(".mongodb.net");
  });
};

export const connectDB = async () => {
 
  try {
    const uri = process.env.MONGO_URI;
    if (isAtlasSeedListUri(uri)) {
      await mongoose.connect(uri, { tls: true });
    } else {
      await mongoose.connect(uri);
    }
    
  } catch (error) {
    const serverErrors = error?.reason?.servers instanceof Map
      ? [...error.reason.servers.values()].map((server) => server.error)
      : [];
    const causeCode = error?.cause?.code
      || error?.code
      || serverErrors.find((serverError) => serverError?.code || serverError?.cause?.code)?.code
      || serverErrors.find((serverError) => serverError?.cause?.code)?.cause?.code
      || "UNKNOWN";
    console.error("MongoDB startup connection failed", {
      errorName: error?.name || "Error",
      errorCode: causeCode,
      mongoUriConfigured: Boolean(process.env.MONGO_URI?.trim()),
    });
    process.exit(1);
  }
};

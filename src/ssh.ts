import { Client, ConnectConfig } from "ssh2";
import { Config } from "./config.js";

export interface ExecResult {
  stdout: string;
  stderr: string;
  code: number;
}

export class SSHClient {
  private config: Config;
  private client: Client | null = null;

  constructor(config: Config) {
    this.config = config;
  }

  private connect(): Promise<Client> {
    return new Promise((resolve, reject) => {
      const client = new Client();
      const connectConfig: ConnectConfig = {
        host: this.config.ssh.host,
        port: this.config.ssh.port,
        username: this.config.ssh.username,
        password: this.config.ssh.password,
        readyTimeout: 20000,
        // Disable strict host key checking for dev environments
        algorithms: {
          serverHostKey: [
            "ssh-rsa",
            "ecdsa-sha2-nistp256",
            "ecdsa-sha2-nistp384",
            "ecdsa-sha2-nistp521",
            "ssh-ed25519",
          ],
        },
      };

      client.on("ready", () => resolve(client));
      client.on("error", (err) =>
        reject(new Error(`SSH connection failed: ${err.message}`)),
      );
      client.connect(connectConfig);
    });
  }

  async exec(command: string): Promise<ExecResult> {
    const client = await this.connect();

    return new Promise((resolve, reject) => {
      client.exec(command, (err, stream) => {
        if (err) {
          client.end();
          return reject(new Error(`exec failed: ${err.message}`));
        }

        let stdout = "";
        let stderr = "";

        stream.on("data", (data: Buffer) => {
          stdout += data.toString();
        });

        stream.stderr.on("data", (data: Buffer) => {
          stderr += data.toString();
        });

        stream.on("close", (code: number) => {
          client.end();
          resolve({
            stdout: stdout.trim(),
            stderr: stderr.trim(),
            code: code ?? 0,
          });
        });
      });
    });
  }

  /**
   * Run multiple commands sequentially in a single SSH session, chained with &&.
   * Returns an array of results in order.
   */
  async execSequential(commands: string[]): Promise<ExecResult[]> {
    const results: ExecResult[] = [];
    for (const cmd of commands) {
      const result = await this.exec(cmd);
      results.push(result);
      // Stop on first non-zero exit
      if (result.code !== 0) {
        break;
      }
    }
    return results;
  }
}

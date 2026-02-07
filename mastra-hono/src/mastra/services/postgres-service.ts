import { Client, Pool } from "@neondatabase/serverless";

export class PostgresService {
  private pool: Pool;
  private isInitialized: boolean = false;

  constructor() {
    if (!process.env.POSTGRES_URL) {
      throw new Error("POSTGRES_URL is not set");
    }
    try {
      this.pool = new Pool({ connectionString: process.env.POSTGRES_URL });

      this.pool.on("error", (err: Error) => {
        this.isInitialized = false;
        console.error("Error from Postgres", err);
      });

      this.pool.on("connect", () => {
        this.isInitialized = true;
        console.log("Connected to Postgres");
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : "Failed to create PostgreSQL connection pool";
      console.error("Error connecting to Postgres", errorMessage);
      throw new Error(errorMessage);
    }
  }

  async initialize(): Promise<void> {
    let client = null;
    try {
        if(!this.pool) {
            throw new Error("PostgreSQL connection pool not initialized");
        }
      client = await this.pool.connect();
      this.isInitialized = true;

      //test connection
      const result = await client.query("SELECT 1 as test");
      if (!result || result.rows.length === 0) {
        throw new Error("Connection test query returned no results");
      }
      client.release();
      client = null;

      this.isInitialized = true;
    } catch (error) {

      if(client) {
        client.release();
        client = null;
      }
      this.isInitialized = false;
      const errorMessage =
        error instanceof Error
          ? error.message
          : "Failed to initialize PostgreSQL connection pool";
      console.error(
        "Error initializing PostgreSQL connection pool",
        errorMessage,
      );
      throw new Error(errorMessage);
    }
  };

  getDocuments = async (index_id: string): Promise<Document[]> => {
    let client = null;
    if(!this.pool) {
      throw new Error("PostgreSQL connection pool not initialized");
    }
    client = await this.pool.connect();
    try {
      const result = await client.query(`SELECT * FROM ${index_id} `);
      return result.rows;
    }
    catch (error) {
      throw new Error("Failed to get documents");
    }
  }
}

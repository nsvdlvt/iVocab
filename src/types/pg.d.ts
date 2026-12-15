declare module "pg" {
  export class Pool {
    constructor(config: Record<string,unknown>);
    query(sql:string, values?:unknown[]): Promise<{rows: any[]}>;
    connect(): Promise<Pick<Pool,"query"> & {release():void}>;
  }
  export class Client {
    constructor(config?: any);
    connect(): Promise<void>;
    query(queryTextOrConfig: string | any, values?: any[]): Promise<any>;
    end(): Promise<void>;
  }
}

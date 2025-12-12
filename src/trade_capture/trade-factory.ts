import {
  OrdStatus,
  SubscriptionRequestType,
  TradeReportType,
  TradeRequestResult,
  TradeRequestStatus,
  TradeRequestType,
  TrdType,
  ITradeCaptureReportRequestAck,
  ITradeCaptureReport,
  ITradeCaptureReportRequest
} from 'jspurefix/dist/types/FIX4.4/repo'

import { TradeReportTransType } from 'jspurefix/dist/types/FIXML50SP2'
import * as request from 'request'
import { promisify } from 'util'

type HyperliquidTrade = {
  coin: string
  side: 'A' | 'B'
  px: string
  sz: string
  time: number
  hash: string
  tid: number
  users: string[]
}

export class TradeFactory {
  private nextTradeId: number = 100000
  private nextExecId: number = 600000
  private readonly securities: string[] =
    [
      'Gold',
      'Silver',
      'Platinum',
      'Magnesium',
      'Steel'
    ]
  private readonly apiUrl: string = 'https://api.hyperliquid.xyz/info'
  private readonly post = promisify(request.post)

  public static tradeCaptureReportRequestAck (tcr: ITradeCaptureReportRequest, status: TradeRequestStatus, result: TradeRequestResult = TradeRequestResult.Successful): Partial<ITradeCaptureReportRequestAck> {
    // send back an ack.
    return {
      TradeRequestID: tcr.TradeRequestID,
      TradeRequestType: tcr.TradeRequestType,
      TradeRequestStatus: status,
      TradeRequestResult: result
    }
  }

  public static tradeCaptureReportRequest (requestId: string, tradeDate: Date): Partial<ITradeCaptureReportRequest> {
    const d0 = tradeDate
    const d1 = new Date(tradeDate.getTime())
    d1.setDate(d1.getDate() + 1)
    return {
      TradeRequestID: 'all-trades',
      TradeRequestType: TradeRequestType.AllTrades,
      SubscriptionRequestType: SubscriptionRequestType.SnapshotAndUpdates,
      TrdCapDtGrp: [
        {
          TransactTime: d0
        },
        {
          TransactTime: d1
        }
      ]
    }
  }

  protected static getRandomInt (min: number, max: number): number {
    min = Math.ceil(min)
    max = Math.floor(max)
    return Math.floor(Math.random() * (max - min)) + min
  }

  public batchOfTradeCaptureReport (toMake?: number): Array<Partial<ITradeCaptureReport>> {
    if (!toMake) {
      toMake = TradeFactory.getRandomInt(4, 8)
    }
    const arr: Array<Partial<ITradeCaptureReport>> = []
    for (let i: number = 0; i < toMake; ++i) {
      const tc: Partial<ITradeCaptureReport> = this.singleTradeCaptureReport()
      arr.push(tc)
    }
    return arr
  }

  public singleTradeCaptureReport (): Partial<ITradeCaptureReport> {
    const tradeReportId = this.nextTradeId++
    const qty: number = TradeFactory.getRandomInt(100, 200)
    const price: number = Math.round(Math.random() * 100 * 100) / 100
    const instrument: number = TradeFactory.getRandomInt(0, this.securities.length - 1)
    const securities = this.securities
    const execId = this.nextExecId++
    return {
      TradeReportID: tradeReportId.toString(),
      TradeReportTransType: TradeReportTransType.New,
      TradeReportType: TradeReportType.Submit,
      TrdType: TrdType.RegularTrade,
      TransactTime: new Date(),
      ExecID: execId.toString(),
      PreviouslyReported: false,
      OrdStatus: OrdStatus.Filled,
      Instrument: {
        SecurityID: `${securities[instrument]}.INC`,
        Symbol: `${securities[instrument]}`
      },
      TradeDate: new Date(),
      LastQty: qty,
      LastPx: price

    }
  }

  public async fetchRecentTradeCaptureReports (coin: string = 'ETH', n: number = 100): Promise<Array<Partial<ITradeCaptureReport>>> {
    const options = {
      uri: this.apiUrl,
      method: 'POST',
      json: {
        type: 'recentTrades',
        coin,
        n
      },
      gzip: true,
      timeout: 15000,
      headers: {
        accept: 'application/json,text/html,application/xhtml+xml,application/xml,text/*;q=0.9, image/*;q=0.8, */*;q=0.7'
      }
    }
    const response = await this.post(options)
    const body = response?.body
    if (!Array.isArray(body)) {
      throw new Error('unexpected recentTrades response shape')
    }
    return body.map((t: HyperliquidTrade) => this.mapHyperliquidTrade(t))
  }

  private mapHyperliquidTrade (trade: HyperliquidTrade): Partial<ITradeCaptureReport> {
    const tradeDate = new Date(trade.time)
    const price = parseFloat(trade.px)
    const qty = parseFloat(trade.sz)
    const id = trade.tid.toString()
    return {
      TradeReportID: id,
      TradeReportTransType: TradeReportTransType.New,
      TradeReportType: TradeReportType.Submit,
      TrdType: TrdType.RegularTrade,
      TransactTime: tradeDate,
      ExecID: id,
      PreviouslyReported: false,
      OrdStatus: OrdStatus.Filled,
      Instrument: {
        SecurityID: trade.coin,
        Symbol: trade.coin
      },
      TradeDate: tradeDate,
      LastQty: qty,
      LastPx: price
    }
  }
}

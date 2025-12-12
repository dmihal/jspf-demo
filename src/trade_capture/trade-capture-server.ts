import { IJsFixLogger, AsciiSession, IJsFixConfig, MsgView } from 'jspurefix'

import {
  ITradeCaptureReport,
  ITradeCaptureReportRequest,
  MsgTag,
  MsgType, SessionRejectReason,
  SubscriptionRequestType, TradeRequestStatus, TradeRequestResult
} from 'jspurefix/dist/types/FIX4.4/repo'
import { TradeFactory } from './trade-factory'

export class TradeCaptureServer extends AsciiSession {
  private readonly logger: IJsFixLogger
  private readonly fixLog: IJsFixLogger
  private readonly tradeFactory: TradeFactory = new TradeFactory()
  private timerHandle: NodeJS.Timeout
  private readonly sentTradeIds: Set<string> = new Set<string>()
  private isPolling: boolean = false

  constructor (public readonly config: IJsFixConfig) {
    super(config)
    this.logReceivedMsgs = true
    this.logger = config.logFactory.logger(`${this.me}:TradeCaptureServer`)
    this.fixLog = config.logFactory.plain(`jsfix.${config?.description?.application?.name}.txt`)
  }

  protected onApplicationMsg (msgType: string, view: MsgView): void {
    this.logger.info(`${view.toJson()}`)
    switch (msgType) {
      case MsgType.TradeCaptureReportRequest: {
        void this.tradeCaptureReportRequest(view.toObject() as ITradeCaptureReportRequest)
        break
      }

      default: {
        const seqNum = view.getTyped(MsgTag.MsgSeqNum) as number
        const msg: string = `${this.me}: unexpected msg type '${msgType}'`
        const fact = this.config.factory
        if (fact != null) {
          this.send(msgType, fact.reject(msgType, seqNum, msg, SessionRejectReason.InvalidMsgType))
        }
        break
      }
    }
  }

  protected onReady (view: MsgView): void {
    // server waits for client to make a request
    this.logger.info('ready for requests.')
  }

  protected onStopped (): void {
    this.logger.info('stopped')
    if (this.timerHandle) {
      clearInterval(this.timerHandle)
    }
  }

  protected onLogon (view: MsgView, user: string, password: string): boolean {
    return true
  }

  // use msgType for example to persist only trade capture messages to database
  protected onDecoded (msgType: string, txt: string): void {
    this.fixLog.info(txt)
  }

  // delimiter substitution now done in encoding
  protected onEncoded (msgType: string, txt: string): void {
    this.fixLog.info(txt)
  }

  private async tradeCaptureReportRequest (tcr: ITradeCaptureReportRequest): Promise<void> {
    this.logger.info(`received tcr ${tcr.TradeRequestID}`)
    const coin = 'ETH'
    try {
      this.send(MsgType.TradeCaptureReportRequestAck, TradeFactory.tradeCaptureReportRequestAck(tcr, TradeRequestStatus.Accepted))
      const batch: Array<Partial<ITradeCaptureReport>> = await this.tradeFactory.fetchRecentTradeCaptureReports(coin, 100)
      batch.forEach((tc: ITradeCaptureReport) => {
        const id = tc.TradeReportID as string
        if (id) {
          this.sentTradeIds.add(id)
        }
        this.send(MsgType.TradeCaptureReport, tc)
      })
      this.send(MsgType.TradeCaptureReportRequestAck, TradeFactory.tradeCaptureReportRequestAck(tcr, TradeRequestStatus.Completed))
      if (tcr.SubscriptionRequestType === SubscriptionRequestType.SnapshotAndUpdates) {
        this.startPolling(coin)
      }
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e))
      this.logger.error(err)
      this.send(MsgType.TradeCaptureReportRequestAck, TradeFactory.tradeCaptureReportRequestAck(tcr, TradeRequestStatus.Rejected, TradeRequestResult.Other))
    }
  }

  private startPolling (coin: string): void {
    if (this.timerHandle) {
      clearInterval(this.timerHandle)
    }
    this.timerHandle = setInterval(async () => {
      if (this.isPolling) {
        return
      }
      this.isPolling = true
      try {
        const trades = await this.tradeFactory.fetchRecentTradeCaptureReports(coin, 100)
        trades.forEach((tc: ITradeCaptureReport) => {
          const id = tc.TradeReportID as string
          if (id && !this.sentTradeIds.has(id)) {
            this.sentTradeIds.add(id)
            this.send(MsgType.TradeCaptureReport, tc)
          }
        })
      } catch (e) {
        const err = e instanceof Error ? e : new Error(String(e))
        this.logger.error(err)
      } finally {
        this.isPolling = false
      }
    }, 5000)
  }
}

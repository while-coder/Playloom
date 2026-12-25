import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import log4js from 'log4js'

export function configureLogging(directory: string) {
  mkdirSync(directory, {recursive: true})
  log4js.configure({
    appenders: {
      console: {
        type: 'console',
        layout: {type: 'pattern', pattern: '[%d{yyyy-MM-dd hh:mm:ss:SSS}] [%p] %c:%l - %m'},
      },
      file: {
        type: 'dateFile',
        encoding: 'utf-8',
        filename: join(directory, 'playloom'),
        alwaysIncludePattern: true,
        numBackups: 7,
        pattern: 'yyyy-MM-dd.log',
        layout: {type: 'pattern', pattern: '[%d{yyyy-MM-dd hh:mm:ss}] [%p] %c:%l - %m'},
      },
    },
    categories: {
      default: {
        enableCallStack: true,
        appenders: ['console', 'file'],
        level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'INFO' : 'ALL'),
      },
    },
  })
}

import {describe,expect,it} from 'vitest'
import {renderToString} from 'react-dom/server'
import {App} from './App'

describe('OrderLens shell',()=>{
  it('renders navigation and empty overview without data',()=>{
    const html=renderToString(<App/>)
    expect(html).toContain('OrderLens')
    expect(html).toContain('Import / Export')
    expect(html).toContain('Import orders to see the trend.')
  })
})

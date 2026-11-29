const test = require('node:test')
const assert = require('node:assert/strict')
const verificacao = require('../services/verificacaoContato')

const chaves = [
    'RESEND_API_KEY', 'RESEND_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM',
    'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM'
]

async function isolado(variaveis, executar) {
    const ambienteOriginal = Object.fromEntries(chaves.map(chave => [chave, process.env[chave]]))
    const fetchOriginal = global.fetch
    chaves.forEach(chave => delete process.env[chave])
    Object.assign(process.env, variaveis)
    try { await executar() }
    finally {
        chaves.forEach(chave => {
            if (ambienteOriginal[chave] === undefined) delete process.env[chave]
            else process.env[chave] = ambienteOriginal[chave]
        })
        global.fetch = fetchOriginal
    }
}

test('envia código por Resend usando apenas o remetente e a chave configurados', async () => {
    await isolado({ RESEND_API_KEY: 're_test', RESEND_FROM: 'EcoWayer <noreply@example.com>' }, async () => {
        global.fetch = async (url, options) => {
            assert.equal(url, 'https://api.resend.com/emails')
            assert.equal(options.headers.Authorization, 'Bearer re_test')
            const body = JSON.parse(options.body)
            assert.deepEqual(body.to, ['pessoa@example.com'])
            assert.equal(body.from, 'EcoWayer <noreply@example.com>')
            assert.match(body.text, /123456/)
            return { ok: true }
        }
        await verificacao.enviar('email', 'pessoa@example.com', '123456')
    })
})

test('envia SMS pelo Twilio e normaliza telefone brasileiro', async () => {
    await isolado({ TWILIO_ACCOUNT_SID: 'AC123', TWILIO_AUTH_TOKEN: 'token', TWILIO_FROM: '+15005550006' }, async () => {
        global.fetch = async (url, options) => {
            assert.equal(url, 'https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json')
            assert.match(options.headers.Authorization, /^Basic /)
            const body = new URLSearchParams(options.body)
            assert.equal(body.get('To'), '+5511999999999')
            assert.equal(body.get('From'), '+15005550006')
            assert.match(body.get('Body'), /654321/)
            return { ok: true }
        }
        await verificacao.enviar('telefone', '11999999999', '654321')
    })
})

test('informa configuração ausente ou recusa do provedor sem expor segredo', async () => {
    await isolado({ RESEND_API_KEY: 're_test', RESEND_FROM: 'noreply@example.com' }, async () => {
        global.fetch = async () => ({ ok: false, status: 403 })
        await assert.rejects(verificacao.enviar('email', 'pessoa@example.com', '123456'), error => {
            assert.equal(error.status, 503)
            assert.match(error.message, /remetente verificado/)
            assert.doesNotMatch(error.message, /re_test/)
            return true
        })
    })
    await isolado({}, async () => {
        await assert.rejects(verificacao.enviar('telefone', '11999999999', '123456'), error => error.status === 503)
    })
})

'use strict';

const { expect } = require('chai');
const { certificateOf, keyOf } = require('./pem');

const BODY = 'MIIBkTCB+wIJAKHBfpegPjMCMA0GCSqGSIb3DQEBCwUAMBExDzANBgNVBAMMBnRl';

describe('PEM text', () => {
    it('takes a certificate as it was pasted', () => {
        const text = `-----BEGIN CERTIFICATE-----\r\n${BODY}\r\n-----END CERTIFICATE-----\r\n`;
        expect(certificateOf(text)).to.equal(`-----BEGIN CERTIFICATE-----\n${BODY}\n-----END CERTIFICATE-----\n`);
    });

    it('repairs a certificate whose line breaks became spaces', () => {
        const text = `  -----BEGIN CERTIFICATE----- ${BODY.slice(0, 20)} ${BODY.slice(20)} -----END CERTIFICATE-----  `;
        expect(certificateOf(text)).to.equal(`-----BEGIN CERTIFICATE-----\n${BODY}\n-----END CERTIFICATE-----\n`);
    });

    it('wraps long lines at 64 characters', () => {
        const long = BODY + BODY;
        const out = certificateOf(`-----BEGIN CERTIFICATE-----${long}-----END CERTIFICATE-----`).split('\n');
        expect(out[1]).to.have.length(64);
        expect(out[2]).to.equal(long.slice(64));
    });

    it('finds the key, also when it was pasted into the same field as the certificate', () => {
        const both = `-----BEGIN CERTIFICATE-----\n${BODY}\n-----END CERTIFICATE-----\n-----BEGIN PRIVATE KEY-----\n${BODY}\n-----END PRIVATE KEY-----`;
        expect(keyOf(both)).to.contain('BEGIN PRIVATE KEY');
        expect(certificateOf(both)).to.not.contain('PRIVATE');
        expect(keyOf(`-----BEGIN RSA PRIVATE KEY-----\n${BODY}\n-----END RSA PRIVATE KEY-----`)).to.contain(
            'RSA PRIVATE KEY',
        );
    });

    it('gives nothing for a path, an empty field or the wrong kind of block', () => {
        expect(certificateOf('/home/pi/Rewe/certificate.pem')).to.equal('');
        expect(keyOf('')).to.equal('');
        expect(keyOf(undefined)).to.equal('');
        expect(keyOf(`-----BEGIN CERTIFICATE-----\n${BODY}\n-----END CERTIFICATE-----`)).to.equal('');
    });
});

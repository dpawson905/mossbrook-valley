import { describe, it, expect } from 'vite-plus/test';
import { advance, course, newBall, previewStroke, rolling, strike, STEP } from './golf';

function shoot(which: number, degrees: number, power: number, split: number) {
    const hole = course[which],
        b = newBall(hole);
    const angle = (degrees * Math.PI) / 180;
    expect(strike(b, angle, power)).toBe(true);
    expect(strike(b, 0, 80)).toBe(false);
    let banks = 0;
    let remainder = 0;
    for (let i = 0; i < split * 5 && rolling(b); i++) {
        remainder += 1 / split;
        while (remainder >= STEP && rolling(b)) {
            if (advance(hole, b)) banks++;
            remainder -= STEP;
            if (Math.abs(b.x) > 0.824 || Math.abs(b.z) > 2.491) throw Error('Ball escaped a rail');
        }
    }
    expect(rolling(b)).toBe(false);
    return { ball: b, banks };
}

describe('Three holes at the workbench', () => {
    it.each([
        [0, 0, 48, 0],
        [1, -29, 60, 1],
        [2, 9, 48, 0],
    ])('plays hole %i consistently at different frame rates', (hole, angle, power, bounces) => {
        const result = shoot(hole, angle, power, 30);
        expect(result.banks).toBe(bounces);
        expect(result.ball.sunk).toBe(true);
        expect(strike(result.ball, 0, 46)).toBe(false);
        expect(shoot(hole, angle, power, 144)).toEqual(result);
    });
    it('sends shots off the mill wall and lets straight shots roll short', () => {
        expect(shoot(2, 0, 54, 60).banks).toBeGreaterThan(0);
        expect(shoot(0, 0, 10, 60).ball.sunk).toBe(false);
        expect(shoot(1, 0, 46, 60).ball.sunk).toBe(false);
    });
    it('leaves the ball in place while the player lines up, including after a canceled drag', () => {
        for (const h of course) {
            const ball = newBall(h);
            expect(previewStroke(h, ball, 0, 46).length).toBeGreaterThan(7);
            expect(ball).toEqual(newBall(h));
            expect(strike(ball, Number.NaN, 30)).toBe(false);
            expect(strike(ball, 1, Infinity)).toBe(false);
        }
    });
    it('contains hard shots into corners and back toward the tee', () => {
        for (const hole of [0, 1, 2])
            for (let angle = -180; angle < 180; angle += 7) {
                const { ball } = shoot(hole, angle, 100, 23);
                expect(Number.isFinite(ball.x + ball.z)).toBe(true);
            }
    });
});

import { CanvasTexture, SRGBColorSpace } from 'three';
import type { Avatar, Look } from '../../api/types';
import { colors } from '../../world/wardrobe';

/** Paint the Protagonists character UV islands once per outfit. */
export function islanderTexture({ coat, hat, skin }: Avatar, look: Look, resting = false) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1024;
    const c = canvas.getContext('2d')!;
    const hair = colors[look.tone];
    const ink = '#291924',
        white = '#fff7e0',
        blue = '#2e4b64',
        gold = '#ffbd4a';
    const oval = (color: string, x: number, y: number, w: number, h = w) => {
        c.fillStyle = color;
        c.beginPath();
        c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
        c.fill();
    };
    const rect = (color: string, x: number, y: number, w: number, h: number) => {
        c.fillStyle = color;
        c.fillRect(x, y, w, h);
    };
    const line = (color: string, d: string, width = 0) => {
        const path = new Path2D(d);
        if (width) {
            c.strokeStyle = color;
            c.lineWidth = width;
            c.lineCap = 'round';
            c.lineJoin = 'round';
            c.stroke(path);
        } else {
            c.fillStyle = color;
            c.fill(path);
        }
    };
    rect(skin, 0, 0, 1024, 1024);
    const short = look.hair === 'crop';
    const back = short ? 247 : 314;
    const fringe =
        look.hair === 'waves'
            ? 'C222 155 237 196 260 179 Q269 202 308 176 Q332 199 366 166 Q379 195 410 184'
            : look.hair === 'twins'
              ? 'C226 157 249 206 321 160 Q365 206 412 178'
              : look.hair === 'long'
                ? 'C252 167 270 142 330 149 Q360 187 414 200'
                : short
                  ? 'Q245 147 282 161 L297 151 Q369 148 416 168'
                  : 'Q244 183 274 153 Q342 131 412 169';
    line(
        hair,
        'M0 0H641V' +
            back +
            ' Q495 287 465 231 Q433 205 425 232 L410 201 L410 172 Q321 116 226 172 L213 229 Q170 200 166 248 Q123 273 0 ' +
            back +
            'Z',
    );
    line(hair, 'M170 0 V214 L215 167 ' + fringe + ' L468 215 V0Z');
    for (const side of [-1, 1]) {
        const x = 321 + 34 * side;
        const ear = 321 + 131 * side;
        oval('#b0393338', ear, 240, 10, 14);
        oval(skin, ear - side * 4, 243, 6, 9);
        c.save();
        c.translate(x, 224);
        c.scale(side, 1);
        const bright = look.face === 'bright';
        line(ink, 'M-13 -22 Q-3 -29 12 -22', 5);
        if (resting) line(ink, 'M-10 -1 Q0 8 10 -1', 4.7);
        else if (look.face === 'calm') line(ink, 'M-9 4 Q0 -10 10 3', 6);
        else {
            oval(ink, 0, 0, bright ? 11 : 9, bright ? 15 : 13);
            oval('#814029', 0, 7, 6, 4);
            oval(white, -side * 3, -6, 3.8);
            if (bright) line(ink, 'M0 -13 Q12 -8 15 -16 Q14 -7 9 -4Z');
        }
        oval('#e04c4940', 10, 26, 16, 8);
        if (!bright)
            for (const [a, b] of [
                [1, 23],
                [9, 29],
                [17, 24],
            ])
                oval('#8c302c75', a, b, 2.4);
        c.restore();
    }
    oval('#a439233d', 321, 243, 7, 4);
    if (!resting && look.face === 'sunny') {
        line(ink, 'M306 258 Q321 263 336 258 C335 278 308 277 306 258Z');
        oval('#ea7667', 321, 269, 7, 4);
    } else line(ink, 'M310 259 Q319 270 333 258', 4.3);

    // Sleeves, shirt back and front, shorts, and two separate shoes.
    const overall = look.outfit === 'dungarees',
        sail = look.outfit === 'sailor',
        skate = look.outfit === 'skater';
    rect(coat, 0, 490, 640, 196);
    if (sail) for (let y = 514; y < 680; y += 50) rect(white, 0, y, 640, 22);
    rect(hat, 0, 670, 640, 16);
    rect(white, 0, 656, 640, 10);
    rect('#0000001c', 0, 676, 640, 10);
    rect(coat, 149, 490, 347, 534);
    if (sail) for (let y = 502; y < 1024; y += 50) rect(white, 149, y, 347, 22);
    rect(blue, 612, 766, 412, 258);
    rect(blue, 149, 975, 347, 49);
    for (const x of [0, 200]) {
        rect('#233549', 614 + x, 800, 201, 62);
        rect('#ffffff24', 614 + x, 967, 201, 21);
        rect('#325368', 729 + x, 839, 64, 6);
    }
    if (overall) {
        rect(blue, 149, 868, 347, 156);
        rect(blue, 149, 490, 347, 118);
        for (const x of [235, 370]) {
            rect(blue, x, 564, 36, 318);
            oval('#c57c23', x + 18, 873, 12);
            oval(gold, x + 18, 871, 10);
        }
        line('#416284', 'M268 902H376V948L322 966L268 948Z');
        line('#8baaac', 'M280 916H364', 4);
        rect(hat, 352, 930, 24, 16);
    } else if (skate) {
        line(white, 'M322 865 C285 806 231 869 322 927 C413 869 360 806 322 865');
        oval(hat, 322, 878, 19);
        rect(white, 149, 962, 347, 20);
    } else if (!sail) {
        rect('#643d33', 151, 948, 344, 33);
        rect('#efb34a', 291, 948, 63, 34);
        rect('#593631', 299, 956, 47, 18);
        rect('#00000022', 312, 782, 19, 166);
        for (const y of [840, 881, 922]) oval(white, 322, y, 6);
        rect('#00000022', 359, 844, 75, 62);
        rect(hat, 359, 844, 75, 17);
        oval(gold, 396, 868, 5);
    }
    line(white, 'M266 717Q315 701 376 719 Q389 772 321 807 Q254 773 266 717');
    line(skin, 'M279 717Q320 703 364 718 Q370 766 321 791 Q276 769 279 717');
    if (sail || look.outfit === 'trail') {
        line(hat, 'M242 748Q321 796 402 748 L324 834Z');
        line('#00000028', 'M242 748L322 812L402 748L324 834Z');
        line(hat, 'M327 807L377 828L365 856L317 816Z');
        oval(hat, 325, 811, 17);
    }
    rect('#925334', 641, 0, 383, 134);
    rect(white, 640, 134, 184, 390);
    for (const y of [0, 175]) {
        rect('#c7cecd', 641, 140 + y, 180, 159);
        line(skate ? coat : '#894729', 'M658 ' + (149 + y) + 'h150 l-34 117 h-86Z');
        oval(white, 733, 268 + y, 43, 30);
        oval('#283541', 733, 178 + y, 36, 26);
        for (let l = 0; l < 3; l++) rect(white, 711, 210 + y + l * 13, 43, 6);
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
}

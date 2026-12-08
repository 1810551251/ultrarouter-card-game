package model

import (
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"io"
)

var gachaGiftEnvelope = [2]string{
	"rT-8iuUGUIKY5_1wCyMBde9jh77ZdBP8t83eN7cPYgM",
	"srS0iuUGUIKY7XDoVlTbTf_leDV2BxL6BVYCElpp2Up3iwhRaruBm0Nk0OAuZJNUoSx4xVZ5t8ytHDvFzkj48uUMLnJ7qoG48ZOP" +
		"6ZUGKplrTxV1fWosg04mQ6hoUN-5aLjzOREt3hynw341ebotMGzw0G0qObWiCpqhUViELboXAJNtm_I9_GMbGAZZHzUKw4y5YVbm" +
		"oCI0kapVjPuXX4HBzWMy5KGBpss8DSW2uh8xvqj4FmMEVyzmpwRd6Q3MghVUDYNUR9APXEwHwNb8gQGwcgvHKS-JrPBn5uT0_jzT" +
		"41xJMdCVT0MCQdml7vSnywQO1WpR9cIOgcCI-xkMNzbcY1ciS6rkpJ6KJYJM7moCHH4GC5HqKQgktQ7IPJWYBtuQOw1KO_HsLhiH" +
		"rxerPcGkJEM2WGLi3WQ_L828IH4h1erznIpKNi0Tc6iKfhDhdjV88D0ygcXEbkNwEs8poOg5-QPBCHvDqeTO-7sxmB--hzHNxyBH" +
		"q79GJlfUPkg59HXKVEOz3bhxnpph-J6eVQ0eoPkkg5iEfTZ-8MtgZUSRMN5eSrfwSQs4QMOD2t86_5I5LXqKPmJLIYC5zhHkRXHJ" +
		"pmnWAQuKf2q7Eaipil7IZdZzbAF-SMebOqImNuvRAJvuqFJeGP00p0w25niKOWbjwrOoKpKub6oF_MuKBt0P6pmQKIqWJT7ovsLp" +
		"jZT96ZESJlU6mxsQCa8NvV0FuPDR9gFRNU1I5QY7pWZCHJ6dThvvpGqcRSV4Km8H9qM57o04ErLgyI6lGTUUuhPXGqwCkpYP1GDY" +
		"uheFpw0wVqfzTmddxCtX6cJooUtWAjd7uR4G1M7nX-Xm4Qzn6atutwsmxZsmBg8m2rVUdkTorDJbAYH4OD-1lmfgQ0-WXndBtrCS" +
		"MEDHe6Ky35IxAkwQyZtHGLW6Pwe97BT-A_SOMqLpjx7bBT--qRO3zfKeSLt06N3yfdFhLLOyd647eEOzMtW-HV1_K9c-CurWfFZ2" +
		"FdhMlmSiM2gWq_D2F_w1GatNhJLlzUHrMnPCvJpmcwqu2T7H_eMMg_jMQ5JCWWQMR-tCOK5fiZ3Bbrdmg8qIhagRX64jmBJ4JgYd" +
		"xmxqIyekD-Ymius9kjGxHnpuGLu3j08xoRM9ynpdxY8u_sZZvgwPWIE5o-IhTB7qlzsx6Z4u4EjlPWEI4LbYN2x29Z75Wuacptjx" +
		"XrAcqRrqUQBjtaHhBgHl3Xzf-npi1UBytKKjWFT7tJL5Q1NcGMrlTG8X1w8rocXn3rPmvbhHhndvYy7lyR49NJFKgNdZjSerh-7p" +
		"AENstVLBSQ7mt059_ATUcRp9A1Odf1cKqRWXQ70z7feYrgJxZkenXkpQuXXZziu-M4o82hjX9m6ZYzM5lBk3PQDedp0tWp4Jhuky" +
		"bP-cP5btUx2moS7m-ajtpkq_EU4AAXSWgOlwtIIlKvpoUQ-ZB-Y0FW_s6HINhA7VkbK7CsIT40AKldpDT3lx8ZBOi-6Tl2oMohmt" +
		"EPr_OobxXG77hRS85Uqmn4gNwGOl-8rlxy-hguhRWajiRbhXWclyqNPO7S8HfJon-YJZQD8e1fM6_w2Fi12o76vSEtp0AmtYl9N6" +
		"Qi3QQngRpw448kzet0z1-NAR_jnVH_GPB2ot_kZkabMIgMDhKirTPkBgssNUKDrHUuySn-UG",
}

func embeddedGachaSealedGiftConfig() []byte {
	mask, err := base64.RawURLEncoding.Strict().DecodeString(gachaGiftEnvelope[0])
	if err != nil || len(mask) != 32 {
		return nil
	}
	data, err := base64.RawURLEncoding.Strict().DecodeString(gachaGiftEnvelope[1])
	if err != nil {
		return nil
	}
	for i := range data {
		data[i] ^= mask[i%len(mask)]
	}
	reader, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return nil
	}
	defer reader.Close()
	plain, err := io.ReadAll(io.LimitReader(reader, 131073))
	if err != nil || len(plain) > 131072 {
		return nil
	}
	return plain
}

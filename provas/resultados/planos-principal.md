# Decupagem do diálogo Ana e Bruno (Gemini)

```
4 planos (o especialista faria 2 ou 3: Ana, Bruno e talvez o detalhe do celular)

1. [close · altura_olhos · bloco 1] Ana, do peito para cima. Capte: 'Tu pegou meu celular?' enquanto ela entra procurando.
2. [medio · altura_olhos · bloco 2] Bruno, da cintura para cima, mexendo a panela. Capte: 'Nem vi teu celular hoje.'; a reação dele sendo confrontado.
3. [medio · altura_olhos · bloco 2] Ana, da cintura para cima. Capte a expressão desconfiada e 'Então por que ele tá no teu bolso?' apontando para o bolso dele.
4. [detalhe · de_cima · bloco 3] Detalhe do bolso de Bruno. Capte o momento em que o celular toca dentro do bolso.
```

Resposta crua:

```json
{
  "shots": [
    {
      "block": 1,
      "framing": "close",
      "angle": "altura_olhos",
      "movement": "parado",
      "orientation": "vertical",
      "description": "Ana, do peito para cima. Capte: 'Tu pegou meu celular?' enquanto ela entra procurando.",
      "location": "Cozinha",
      "wardrobe": "Roupa casual",
      "why": "O gancho começa no close para prender a atenção com a pergunta.",
      "people": [
        "Ana"
      ]
    },
    {
      "block": 2,
      "framing": "medio",
      "angle": "altura_olhos",
      "movement": "parado",
      "orientation": "vertical",
      "description": "Bruno, da cintura para cima, mexendo a panela. Capte: 'Nem vi teu celular hoje.'; a reação dele sendo confrontado.",
      "location": "Cozinha",
      "wardrobe": "Roupa casual",
      "why": "Mostra a resposta e a reação de Bruno no plano médio.",
      "people": [
        "Bruno"
      ]
    },
    {
      "block": 2,
      "framing": "medio",
      "angle": "altura_olhos",
      "movement": "parado",
      "orientation": "vertical",
      "description": "Ana, da cintura para cima. Capte a expressão desconfiada e 'Então por que ele tá no teu bolso?' apontando para o bolso dele.",
      "location": "Cozinha",
      "wardrobe": "Roupa casual",
      "why": "Captura a acusação e o gesto de Ana.",
      "people": [
        "Ana"
      ]
    },
    {
      "block": 3,
      "framing": "detalhe",
      "angle": "de_cima",
      "movement": "parado",
      "orientation": "vertical",
      "description": "Detalhe do bolso de Bruno. Capte o momento em que o celular toca dentro do bolso.",
      "location": "Cozinha",
      "wardrobe": "Roupa casual",
      "why": "O detalhe do bolso revela a prova do crime com o som do celular.",
      "people": [
        "Bruno"
      ]
    }
  ]
}
```

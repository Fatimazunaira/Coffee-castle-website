import { useState } from "react";

function Payment() {
  const [name, setName] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvc, setCvc] = useState("");
  const [paid, setPaid] = useState(false);

  function handleSubmit(e) {
    e.preventDefault();
    setPaid(true);
  }

  if (paid) {
    return (
      <div className="payment-page">
        <h2>Payment successful</h2>
        <p>Thank you, {name}! Your order is placed.</p>
      </div>
    );
  }

  return (
    <div className="payment-page">
      <h2>Pay by card</h2>
      <p>Test card: 4242 4242 4242 4242</p>

      <form onSubmit={handleSubmit}>
        <input
          placeholder="Name on card"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />

        <input
          placeholder="Card number"
          value={cardNumber}
          onChange={(e) => setCardNumber(e.target.value)}
          required
        />

        <input
          placeholder="Expiry (MM/YY)"
          value={expiry}
          onChange={(e) => setExpiry(e.target.value)}
          required
        />

        <input
          placeholder="CVC"
          value={cvc}
          onChange={(e) => setCvc(e.target.value)}
          required
        />

        <button type="submit">Pay now</button>
      </form>
    </div>
  );
}

export default Payment;
